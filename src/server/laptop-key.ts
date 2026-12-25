import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Whether a request comes from the laptop. Only the laptop and the server know the key, and
 * comparing it takes equally long for every wrong one, so that nobody can guess it bit by bit.
 */
export function isFromLaptop(headers: Headers, key: string | undefined): boolean {
  const [, given = ""] = headers.get("authorization")?.match(/^Bearer (.+)$/) ?? [];
  if (!key) {
    return false;
  }
  const fingerprint = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(fingerprint(given), fingerprint(key));
}
