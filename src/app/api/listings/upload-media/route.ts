import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import {
  cloudinaryBusinessFolder,
  cloudinaryPendingFolder,
  uploadImageToCloudinary,
} from "@/lib/cloudinary.server";
import { validateManageToken } from "@/lib/listing-verification-store";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/**
 * Uploads go straight to Cloudinary (signed REST). The old flow wrote
 * processed files to public/uploads via sharp + fs, which cannot work on
 * Cloudflare Workers and was already broken on Vercel's read-only FS.
 * Resizing/format conversion is done by Cloudinary incoming
 * transformations (logo max 256px, gallery max 1200px, webp).
 */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const type = String(form.get("type") ?? "");
    const sessionId = String(form.get("sessionId") ?? "").trim();
    const businessId = String(form.get("businessId") ?? "").trim();
    const token = String(form.get("token") ?? "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }
    if (type !== "logo" && type !== "gallery") {
      return NextResponse.json({ error: "Invalid upload type." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "File too large (max 8 MB)." }, { status: 400 });
    }
    if (file.type && !ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Invalid image file. Use JPEG, PNG, WebP, GIF or AVIF." },
        { status: 400 },
      );
    }

    let folder: string;
    if (businessId) {
      if (!token || !(await validateManageToken(businessId, token))) {
        return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
      }
      folder = cloudinaryBusinessFolder(businessId);
    } else if (sessionId) {
      folder = cloudinaryPendingFolder(sessionId);
    } else {
      return NextResponse.json({ error: "Missing session or business id." }, { status: 400 });
    }

    const publicId =
      type === "logo" ? "logo" : `gallery-${randomUUID().slice(0, 8)}`;
    const url = await uploadImageToCloudinary({
      file,
      folder,
      publicId,
      transformation:
        type === "logo" ? "w_256,h_256,c_limit" : "w_1200,h_1200,c_limit",
      format: "webp",
      quality: type === "logo" ? 86 : 82,
    });

    return NextResponse.json({ url, type });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
