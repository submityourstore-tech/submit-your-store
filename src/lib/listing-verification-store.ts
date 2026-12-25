import {
  signStatelessToken,
  verifyStatelessToken,
} from "@/lib/stateless-token.server";
import type { ManageSessionRecord } from "@/types/listing";

const KIND = "manage-session";

/**
 * Stateless manage-listing sessions: the token is a signed JWT
 * {businessId, email, exp}. Replaces the filesystem JSON store, which
 * cannot work on Cloudflare Workers (and was broken on Vercel's read-only
 * FS). Trade-off: no server-side revocation — a token stays valid until
 * expiry (7 days) even if a newer claim happens.
 */
export async function createManageSession(
  businessId: string,
  email: string,
  daysValid = 7,
): Promise<{ token: string; record: ManageSessionRecord }> {
  const normalizedEmail = email.toLowerCase();
  const token = await signStatelessToken(
    KIND,
    { businessId, email: normalizedEmail },
    daysValid * 86400,
  );
  const record: ManageSessionRecord = {
    businessId,
    email: normalizedEmail,
    // No server-side copy is kept; kept for type compatibility only.
    tokenHash: "",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + daysValid * 86400000).toISOString(),
  };
  return { token, record };
}

export async function validateManageToken(
  businessId: string,
  token: string,
): Promise<ManageSessionRecord | null> {
  const payload = await verifyStatelessToken(KIND, token);
  if (!payload) return null;
  if (payload.businessId !== businessId || typeof payload.email !== "string") {
    return null;
  }
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  return {
    businessId,
    email: payload.email,
    tokenHash: "",
    createdAt: new Date(iat * 1000).toISOString(),
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
