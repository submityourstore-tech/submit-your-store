import {
  cloudinaryBusinessFolder,
  uploadImageToCloudinary,
} from "@/lib/cloudinary.server";

export async function uploadRemoteImageToCloudinary(
  imageUrl: string,
  businessId: string,
  publicId: string,
): Promise<string> {
  const trimmed = imageUrl.trim();
  if (!trimmed.startsWith("http")) {
    throw new Error(`Invalid image URL: ${trimmed}`);
  }

  const folder = cloudinaryBusinessFolder(businessId);
  const opts = { folder, publicId, format: "webp", quality: 85 } as const;

  try {
    // Cloudinary fetches the remote URL itself.
    return await uploadImageToCloudinary({ file: trimmed, ...opts });
  } catch (remoteErr) {
    console.warn(`Cloudinary remote fetch failed for ${publicId}, downloading locally:`, remoteErr);

    const response = await fetch(trimmed, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      throw new Error(`Failed to download image (${response.status}): ${trimmed}`);
    }
    const blob = await response.blob();
    return uploadImageToCloudinary({ file: blob, ...opts });
  }
}

export async function uploadBusinessMediaFromUrls(
  businessId: string,
  logoUrl?: string | null,
  galleryUrls: string[] = [],
): Promise<{ logo?: string; gallery: string[] }> {
  let logo: string | undefined;
  const gallery: string[] = [];

  if (logoUrl?.trim()) {
    try {
      logo = await uploadRemoteImageToCloudinary(logoUrl.trim(), businessId, "logo");
    } catch (err) {
      console.error(`Logo upload failed for ${businessId}:`, err);
    }
  }

  let index = 1;
  for (const url of galleryUrls) {
    if (!url?.trim()) continue;
    try {
      const uploaded = await uploadRemoteImageToCloudinary(url.trim(), businessId, `gallery-${index}`);
      gallery.push(uploaded);
      index += 1;
    } catch (err) {
      console.error(`Gallery upload failed for ${businessId} image ${index}:`, err);
    }
  }

  return { logo, gallery };
}
