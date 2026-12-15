import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  createHash,
  createHmac,
} from "node:crypto";
const derive = (text: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      text,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
export async function hashPassword(text: string) {
  const salt = randomBytes(16);
  return `scrypt-v1:${salt.toString("hex")}:${(await derive(text, salt)).toString("hex")}`;
}
const dummy = `scrypt-v1:${"00".repeat(16)}:${"00".repeat(64)}`;
export async function verifyPassword(
  text: string,
  encoded: string | null | undefined,
) {
  const [, salt, key] = (encoded ?? dummy).split(":");
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(key))
    return false;
  return (
    timingSafeEqual(
      await derive(text, Buffer.from(salt, "hex")),
      Buffer.from(key, "hex"),
    ) && !!encoded
  );
}
export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function validTotpStep(
  secret: string,
  code: string,
  at = Date.now(),
): bigint | null {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  if (!/^[A-Z2-7]{32,128}$/.test(secret) || !/^\d{6}$/.test(code)) return null;
  const bits = Array.from(secret, (c) =>
    alphabet.indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)),
  );
  for (const delta of [-1, 0, 1]) {
    const step = BigInt(Math.floor(at / 30000) + delta),
      counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(step);
    const mac = createHmac("sha1", key).update(counter).digest();
    const digits = ((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000)
      .toString()
      .padStart(6, "0");
    if (timingSafeEqual(Buffer.from(code), Buffer.from(digits))) return step;
  }
  return null;
}
