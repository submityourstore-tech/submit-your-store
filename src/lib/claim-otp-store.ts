import {
  hashOtpCode,
  otpCodeMatches,
  randomOtpCode,
  signStatelessToken,
  verifyStatelessToken,
} from "@/lib/stateless-token.server";

const KIND = "claim-otp";
const TTL_SECONDS = 15 * 60;

export type ClaimOtpRecord = {
  id: string;
  businessId: string;
  businessName: string;
  email: string;
  codeHash: string;
  expiresAt: string;
  verifiedAt?: string;
};

/**
 * Stateless: the verificationId returned to the client is a signed JWT
 * carrying the claim details and an HMAC of the code. No filesystem or DB
 * state, so this works identically on Vercel and Cloudflare Workers.
 * Codes are replayable within the 15-minute window (no single-use store);
 * claiming an already-claimed listing is rejected by getClaimableBusiness.
 */
export async function createClaimOtp(input: {
  businessId: string;
  businessName: string;
  email: string;
}): Promise<{ id: string; code: string }> {
  const code = randomOtpCode();
  const id = await signStatelessToken(
    KIND,
    {
      businessId: input.businessId,
      businessName: input.businessName,
      email: input.email,
      codeHash: hashOtpCode(KIND, code),
    },
    TTL_SECONDS,
  );
  return { id, code };
}

export async function findPendingClaimOtp(id: string): Promise<ClaimOtpRecord | undefined> {
  const payload = await verifyStatelessToken(KIND, id);
  if (!payload) return undefined;
  const { businessId, businessName, email, codeHash, exp } = payload;
  if (
    typeof businessId !== "string" ||
    typeof businessName !== "string" ||
    typeof email !== "string" ||
    typeof codeHash !== "string"
  ) {
    return undefined;
  }
  return {
    id,
    businessId,
    businessName,
    email,
    codeHash,
    expiresAt: new Date((typeof exp === "number" ? exp : 0) * 1000).toISOString(),
  };
}

export function claimOtpCodeMatches(record: ClaimOtpRecord, code: string): boolean {
  return otpCodeMatches(KIND, code, record.codeHash);
}
