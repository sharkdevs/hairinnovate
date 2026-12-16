import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isMerchantPhotoFile, webpSize } from "@hair/shared";

/**
 * Stages the processed photos a private catalogue media manifest names into a private
 * MERCHANT_MEDIA_DIR for the local preview, after checking each file's hash, format, limits and a
 * full decode. Nothing is copied unless every named photo passes. Writes a decode record for replay.
 *
 *   node --import tsx scripts/stage-merchant-media.ts <photos.json> <source-dir> <target-dir> <record.json>
 */
const repo = resolve(__dirname, "..");
const named = /^\/photos\/merchant\/([0-9a-f]{64})\.webp$/;

function privatePath(path: string) {
  if (!isAbsolute(path)) return false;
  const inside = relative(repo, resolve(path));
  // Inside the checkout, only the ignored local workspace may hold private media.
  return (
    inside.startsWith("..") ||
    isAbsolute(inside) ||
    inside === ".local" ||
    inside.startsWith(`.local${sep}`)
  );
}

async function main() {
  const [manifest, source, target, record, ...extra] = process.argv.slice(2);
  if (
    !manifest ||
    !source ||
    !target ||
    !record ||
    extra.length ||
    ![manifest, source, target, record].every(privatePath)
  )
    throw new Error(
      "Give absolute private paths: <photos.json> <source-dir> <target-dir> <record.json>.",
    );
  const sharp = (await import("sharp")).default;
  const text = await readFile(manifest);
  const rows: unknown = JSON.parse(text.toString("utf8"));
  if (!Array.isArray(rows))
    throw new Error("The media manifest is not a list.");
  const hashes = [
    ...new Set(
      rows.map((row) => {
        const match = named.exec(
          String((row as { url?: unknown } | null)?.url ?? ""),
        );
        if (!match) throw new Error("A media row has no imported photo path.");
        return match[1]!;
      }),
    ),
  ].sort();
  const checked: {
    file: string;
    bytes: number;
    width: number;
    height: number;
    channels: number;
    decodedSha256: string;
  }[] = [];
  for (const hash of hashes) {
    const bytes = await readFile(join(source, `${hash}.webp`));
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      throw new Error(`${hash.slice(0, 12)}: content does not match its name.`);
    if (!isMerchantPhotoFile(bytes))
      throw new Error(`${hash.slice(0, 12)}: not a staged-format photo.`);
    const header = webpSize(bytes)!;
    // Only a decoder shows the compressed image is whole; any warning fails the photo.
    const { data, info } = await sharp(bytes, { failOn: "warning" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (
      info.width !== header.width ||
      info.height !== header.height ||
      data.length !== info.width * info.height * info.channels
    )
      throw new Error(`${hash.slice(0, 12)}: decoded size differs.`);
    checked.push({
      file: `${hash}.webp`,
      bytes: bytes.length,
      width: info.width,
      height: info.height,
      channels: info.channels,
      decodedSha256: createHash("sha256").update(data).digest("hex"),
    });
  }
  await mkdir(target, { recursive: true });
  for (const { file } of checked)
    await copyFile(join(source, file), join(target, file));
  const others = (await readdir(target)).filter(
    (file) => !checked.some((c) => c.file === file),
  );
  await writeFile(
    record,
    `${JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        manifestSha256: createHash("sha256").update(text).digest("hex"),
        decoder: `sharp ${sharp.versions.sharp}, libwebp ${sharp.versions.webp}`,
        photos: checked,
        otherFilesInTarget: others,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      staged: checked.length,
      decoded: checked.length,
      otherFilesInTarget: others.length,
    }),
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Staging failed.");
  process.exitCode = 1;
});
