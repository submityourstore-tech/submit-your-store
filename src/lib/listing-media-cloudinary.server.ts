/**
 * Listing media URLs are Cloudinary URLs end-to-end now: uploads go
 * straight to Cloudinary (see /api/listings/upload-media), so resolving a
 * payload is just filtering out legacy local paths that can no longer be
 * produced. Kept as a named step so businesses-write has one place that
 * normalizes media before persisting to Supabase.
 */

function isLocalMediaUrl(url: string): boolean {
  return url.startsWith("/businesses/") || url.startsWith("/uploads/pending/");
}

export async function resolveListingMediaUrls(
  _businessId: string,
  _sessionId: string | undefined,
  logo?: string,
  gallery?: string[],
): Promise<{ logo?: string; gallery: string[] }> {
  const resolvedLogo = logo?.trim();
  const finalLogo =
    resolvedLogo && !isLocalMediaUrl(resolvedLogo) ? resolvedLogo : undefined;
  const finalGallery = (gallery ?? [])
    .map((url) => url.trim())
    .filter((url) => url && !isLocalMediaUrl(url))
    .slice(0, 3);
  return { logo: finalLogo, gallery: finalGallery };
}
