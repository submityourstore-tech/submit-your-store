import { createHash } from "crypto";

/**
 * Cloudinary uploads via the signed REST API (fetch + FormData) instead of
 * the Node SDK, so the same code runs on Vercel and Cloudflare Workers.
 * Signature: SHA-1 of alphabetically sorted `key=value` params joined with
 * `&`, with the API secret appended (Cloudinary's documented scheme).
 */

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

function getConfig(): CloudinaryConfig {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      "Missing Cloudinary env vars. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.",
    );
  }
  return { cloudName, apiKey, apiSecret };
}

export function cloudinaryBusinessFolder(businessId: string): string {
  return `submit-your-store/businesses/${businessId.replace(/[^a-zA-Z0-9-]/g, "")}`;
}

export function cloudinaryPendingFolder(sessionId: string): string {
  return `submit-your-store/pending/${sessionId.replace(/[^a-zA-Z0-9-]/g, "")}`;
}

export type CloudinaryUploadInput = {
  /** Remote URL, or a Blob/File with bytes to upload. */
  file: string | Blob;
  folder: string;
  publicId: string;
  /** Incoming transformation, e.g. "w_256,h_256,c_limit". */
  transformation?: string;
  format?: string;
  quality?: number;
};

export async function uploadImageToCloudinary(
  input: CloudinaryUploadInput,
): Promise<string> {
  const { cloudName, apiKey, apiSecret } = getConfig();
  const timestamp = Math.floor(Date.now() / 1000);

  const signedParams: Record<string, string> = {
    folder: input.folder,
    overwrite: "true",
    public_id: input.publicId,
    timestamp: String(timestamp),
  };
  if (input.transformation) signedParams.transformation = input.transformation;
  if (input.format) signedParams.format = input.format;
  if (input.quality != null) signedParams.quality = String(input.quality);

  const toSign = Object.keys(signedParams)
    .sort()
    .map((key) => `${key}=${signedParams[key]}`)
    .join("&");
  const signature = createHash("sha1").update(`${toSign}${apiSecret}`).digest("hex");

  const form = new FormData();
  form.append("file", input.file);
  form.append("api_key", apiKey);
  form.append("signature", signature);
  for (const [key, value] of Object.entries(signedParams)) {
    form.append(key, value);
  }

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    { method: "POST", body: form, signal: AbortSignal.timeout(30_000) },
  );
  const result = (await response.json().catch(() => null)) as {
    secure_url?: string;
    error?: { message?: string };
  } | null;

  if (!response.ok || !result?.secure_url) {
    throw new Error(
      result?.error?.message ??
        `Cloudinary upload failed (${response.status}) for ${input.publicId}`,
    );
  }
  return result.secure_url;
}
