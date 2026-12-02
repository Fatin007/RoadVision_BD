// Reading location from photos and the device, and shrinking photos before upload.

export type PhotoMeta = { lat: number | null; lng: number | null; capturedAt: Date | null };

/** GPS and capture time from the photo's EXIF data. Must run on the ORIGINAL file:
 *  re-encoding on a canvas (downscalePhoto) throws EXIF away. */
export async function readPhotoMeta(file: File): Promise<PhotoMeta> {
  const exifr = (await import("exifr")).default; // loaded only when a photo is chosen
  const [gps, tags] = await Promise.all([
    exifr.gps(file).catch(() => null),
    exifr.parse(file, ["DateTimeOriginal"]).catch(() => null),
  ]);
  const lat = typeof gps?.latitude === "number" ? gps.latitude : null;
  const lng = typeof gps?.longitude === "number" ? gps.longitude : null;
  const valid = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  const taken = tags?.DateTimeOriginal instanceof Date ? tags.DateTimeOriginal : null;
  return { lat: valid ? lat : null, lng: valid ? lng : null, capturedAt: taken };
}

export type DeviceFix = { lat: number; lng: number; accuracy: number };

/** The device's current position. Rejects with a readable message. */
export function getDeviceLocation(timeoutMs = 20000): Promise<DeviceFix> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("This browser can't share its location."));
      return;
    }
    if (!window.isSecureContext) {
      reject(new Error("Location only works on https:// or localhost. Open the site through the tunnel link."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? "Location access was blocked. Allow it in your browser settings, or set the spot on the map."
              : "Couldn't get your location. Try again outdoors, or set the spot on the map.",
          ),
        ),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Shrink to at most `maxSide` px on the longest side and re-encode as JPEG.
 *  createImageBitmap applies the EXIF rotation, so the result is upright. */
export async function downscalePhoto(file: File, maxSide = 1600, quality = 0.88): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser can't open that photo format. Try a JPEG or PNG.");
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  if (!blob) throw new Error("Couldn't prepare the photo for upload.");
  return blob;
}

export const MAX_PHOTO_MB = 10;
export const MAX_VIDEO_MB = 50;
export const MAX_VIDEO_SECONDS = 60;

export const isVideoFile = (file: File) =>
  file.type.startsWith("video/") || /\.(mp4|mov|m4v|3gp|webm|mkv)$/i.test(file.name);

/** Length of a video in seconds, read by the browser (null if it can't tell, e.g. HEVC on desktop). */
export function videoDuration(file: File, timeoutMs = 8000): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    const done = (value: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      v.removeAttribute("src");
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/** Centre of Dhaka: where the map starts when there is no location yet. */
export const DHAKA = { lat: 23.8103, lng: 90.4125 };
