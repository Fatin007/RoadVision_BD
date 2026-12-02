// Image links for the stage images stored in Cloudinary. Cloudinary resizes and converts
// on the fly from the transformation in the URL (counted against the free plan's credits).

const CLOUD = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

/** URL for a stored image. `transform` is a Cloudinary transformation, e.g. "w_400,h_300,c_fill". */
export function imageUrl(publicId: string, transform = "f_auto,q_auto"): string | null {
  if (!CLOUD) return null;
  const t = transform.includes("f_auto") ? transform : `${transform},f_auto,q_auto`;
  return `https://res.cloudinary.com/${CLOUD}/image/upload/${t}/${publicId}`;
}

export const thumbnail = (publicId: string) => imageUrl(publicId, "w_480,h_360,c_fill,g_auto");
