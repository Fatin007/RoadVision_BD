"""Start the RoadVision BD API locally.

    python webapp/run_api.py              # http://127.0.0.1:7860, auto-reload on code changes
    python webapp/run_api.py --lan        # also reachable from other devices on your Wi-Fi
    python webapp/run_api.py --no-reload

Works from any folder. Reads settings from webapp/server/.env if it exists.
"""

import argparse
from pathlib import Path

import uvicorn

ROOT = Path(__file__).resolve().parent.parent  # repository root (holds processing/, detection/)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=7860)
    parser.add_argument("--lan", action="store_true", help="listen on all interfaces (0.0.0.0)")
    parser.add_argument("--no-reload", action="store_true")
    args = parser.parse_args()

    env_file = ROOT / "webapp" / "server" / ".env"
    uvicorn.run(
        "webapp.server.app.main:app",
        app_dir=str(ROOT),
        host="0.0.0.0" if args.lan else "127.0.0.1",
        port=args.port,
        reload=not args.no_reload,
        # Watch only Python code, not the Next.js folder and its node_modules.
        reload_dirs=None if args.no_reload else [
            str(ROOT / "webapp" / "server"), str(ROOT / "processing"), str(ROOT / "detection")],
        env_file=str(env_file) if env_file.exists() else None,
        access_log=False,  # the API logs each request itself (webapp/server/app/logs.py)
    )


if __name__ == "__main__":
    main()
