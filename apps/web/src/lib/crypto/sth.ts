import { canonicalBytes, hexToBytes, isLowercaseHex, type SthPayload } from "@tlog/shared";

export type SignedTreeHead = SthPayload & { readonly signature: string };

export function utcTimestamp(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 19) === value.slice(0, 19)
  );
}

export async function verifySignature(publicKey: string, payload: unknown, signature: string) {
  const key = await crypto.subtle.importKey("raw", hexToBytes(publicKey, 32), "Ed25519", false, [
    "verify",
  ]);
  if (
    !(await crypto.subtle.verify(
      "Ed25519",
      key,
      hexToBytes(signature, 64),
      canonicalBytes(payload),
    ))
  )
    throw new Error("Invalid signature");
}

export async function verifySignedTreeHead({
  treeSize,
  timestamp,
  rootHash,
  signature,
}: SignedTreeHead) {
  const pin = process.env.NEXT_PUBLIC_LOG_PUBLIC_KEY;
  if (
    !isLowercaseHex(pin, 32) ||
    !Number.isSafeInteger(treeSize) ||
    treeSize < 1 ||
    treeSize > 2_147_483_647 ||
    !utcTimestamp(timestamp) ||
    !isLowercaseHex(rootHash, 32)
  )
    throw new Error("Invalid signed tree head or log key");
  await verifySignature(pin, { treeSize, timestamp, rootHash }, signature);
  return { treeSize, timestamp, rootHash, signature };
}
