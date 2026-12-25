import {
  hashOtpCode,
  otpCodeMatches,
  randomOtpCode,
  signStatelessToken,
  verifyStatelessToken,
} from "@/lib/stateless-token.server";

const KIND = "review-auth-otp";
const TTL_SECONDS = 15 * 60;

export type ReviewAuthRecord = {
  id: string;
  email: string;
  name: string;
  phone: string;
  codeHash: string;
  expiresAt: string;
  verifiedAt?: string;
};

/**
 * Stateless: the verificationId returned to the client is a signed JWT
 * carrying the reviewer details and an HMAC of the code. No filesystem or
 * DB state, so this works identically on Vercel and Cloudflare Workers.
 * Codes are replayable within the 15-minute window (no single-use store).
 */
export async function createReviewAuth(input: {
  email: string;
  name: string;
  phone: string;
}): Promise<{ id: string; code: string }> {
  const code = randomOtpCode();
  const id = await signStatelessToken(
    KIND,
    {
      email: input.email,
      name: input.name,
      phone: input.phone,
      codeHash: hashOtpCode(KIND, code),
    },
    TTL_SECONDS,
  );
  return { id, code };
}

export async function findPendingReviewAuth(id: string): Promise<ReviewAuthRecord | undefined> {
  const payload = await verifyStatelessToken(KIND, id);
  if (!payload) return undefined;
  const { email, name, phone, codeHash, exp } = payload;
  if (
    typeof email !== "string" ||
    typeof name !== "string" ||
    typeof phone !== "string" ||
    typeof codeHash !== "string"
  ) {
    return undefined;
  }
  return {
    id,
    email,
    name,
    phone,
    codeHash,
    expiresAt: new Date((typeof exp === "number" ? exp : 0) * 1000).toISOString(),
  };
}

export function reviewAuthCodeMatches(record: ReviewAuthRecord, code: string): boolean {
  return otpCodeMatches(KIND, code, record.codeHash);
}
