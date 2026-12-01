"""Upload a photo to the running API as the dev user and wait for the result.

    python webapp/run_api.py                       # in one terminal
    python webapp/scripts/smoke_upload.py          # in another

    python webapp/scripts/smoke_upload.py my_photo.jpg --lat 23.7330 --lng 90.4172

Without a photo it uses the test image, placed at Motijheel (Dhaka South). A photo with
GPS in its EXIF data uses that location instead of --lat/--lng.
"""

import argparse
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from dev_token import get_dev_token  # noqa: E402

SAMPLE = Path(__file__).resolve().parents[1] / "server" / "tests" / "data" / "pothole.jpg"


def main():
    parser = argparse.ArgumentParser(description="Upload a photo to the local API and wait for the result.")
    parser.add_argument("photo", nargs="?", default=str(SAMPLE))
    parser.add_argument("--lat", type=float, default=23.7330)
    parser.add_argument("--lng", type=float, default=90.4172)
    parser.add_argument("--api", default="http://127.0.0.1:7860")
    args = parser.parse_args()

    headers = {"Authorization": f"Bearer {get_dev_token()}"}
    with httpx.Client(base_url=args.api, timeout=60) as client:
        health = client.get("/health").json()
        print(f"API: model {health['model']}, database {health['database']}, storage {health['storage']}")

        photo = Path(args.photo)
        resp = client.post(
            "/reports",
            headers=headers,
            files={"file": (photo.name, photo.read_bytes(), "image/jpeg")},
            data={"lat": args.lat, "lng": args.lng, "location_source": "manual"},
        )
        if resp.status_code != 202:
            sys.exit(f"Upload rejected ({resp.status_code}): {resp.json().get('detail')}")
        body = resp.json()
        loc = body["location"]
        print(f"Report {body['id']}")
        print(f"  location {loc['lat']:.5f}, {loc['lng']:.5f} (from {loc['source']})")
        print(f"  authority {body['authority']['name'] if body['authority'] else 'none'}")

        start = time.time()
        while True:
            report = client.get(f"/reports/{body['id']}", headers=headers).json()
            if report["status"] != "processing":
                break
            if time.time() - start > 180:
                sys.exit("Still processing after 3 minutes; check the API terminal for errors.")
            time.sleep(1)

    print(f"  status {report['status']} after {time.time() - start:.1f} s")
    if report["status"] == "done":
        print(f"  {report['pothole_count']} pothole(s), best confidence {report['max_confidence']:.0%}, "
              f"pothole #{report['pothole_id']}")
        for stage, info in report["stages"].items():
            print(f"  {stage:11s} {info['url'] or info['public_id']}")
    elif report.get("error"):
        print(f"  error: {report['error']}")


if __name__ == "__main__":
    try:
        main()
    except httpx.ConnectError:
        sys.exit("Can't reach the API. Start it first: python webapp/run_api.py")
    except RuntimeError as exc:
        sys.exit(str(exc))
