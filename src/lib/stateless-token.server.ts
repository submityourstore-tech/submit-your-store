import { createHmac, timingSafeEqual } from "crypto";
import { SignJWT, jwtVerify } from "jose";

/**
 * Stateless signed tokens (HS256 JWT via jose) for short-lived verification
 * state. Replaces the old filesystem JSON stores, which cannot work on
 * Cloudflare Workers (no persistent FS) and were already broken on Vercel's
 * read-only deployment filesystem.
 *
 * Trade-off: no server-side revocation / single-use enforcement. Tokens are
 * short-lived (OTP 15 min, manage session 7 days) and OTP codes are stored
 * only as an HMAC keyed with AUTH_SECRET, so a token holder cannot brute
 * force the 6-digit code offline.
 */

function getSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("AUTH_SECRET is required for verification tokens.");
  }
  return new TextEncoder().encode(secret);
}

export async function signStatelessToken(
  kind: string,
  payload: Record<string, unknown>,
  ttlSeconds: number,
): Promise<string> {
  return new SignJWT({ v: kind, ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecret());
}

export async function verifyStatelessToken(
  kind: string,
  token: string,
): Promise<Record<string, unknown> | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (payload.v !== kind) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Keyed hash for OTP codes embedded in a token the requester can read. */
export function hashOtpCode(kind: string, code: string): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("AUTH_SECRET is required for verification tokens.");
  }
  return createHmac("sha256", secret).update(`${kind}:${code}`).digest("hex");
}

export function otpCodeMatches(kind: string, code: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOtpCode(kind, code), "utf8");
  const expected = Buffer.from(expectedHash, "utf8");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function randomOtpCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}
