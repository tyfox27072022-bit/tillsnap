import { createHmac, timingSafeEqual } from "node:crypto";

export function validStripeSignature(
  raw: string,
  header: string,
  secret: string,
  nowMs = Date.now(),
  toleranceSeconds = 300,
): boolean {
  const parts = header.split(",").map((part) => part.trim().split("="));
  const timestamp = parts.find((part) => part[0] === "t")?.[1];
  const signatures = parts.filter((part) => part[0] === "v1").map((part) => part[1] ?? "");
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  const signedAt = Number(timestamp);
  if (!Number.isSafeInteger(signedAt) || Math.abs(Math.floor(nowMs / 1000) - signedAt) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest();
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const candidate = Buffer.from(signature, "hex");
    return expected.length === candidate.length && timingSafeEqual(expected, candidate);
  });
}
