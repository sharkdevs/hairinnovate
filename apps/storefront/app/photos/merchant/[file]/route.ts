import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { isMerchantPhotoFile, merchantPhotoLimits } from "@hair/shared";

export const dynamic = "force-dynamic";

const fileName = /^([0-9a-f]{64})\.webp$/;

/** Processed preview photos live outside the build and public source; only local and test previews serve them. */
function mediaDirectory() {
  const dir = process.env.MERCHANT_MEDIA_DIR;
  return ["local", "test"].includes(process.env.APP_ENV ?? "") &&
    dir &&
    isAbsolute(dir)
    ? dir
    : null;
}

const missing = () =>
  new Response("Not found", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const match = fileName.exec(file);
  const dir = mediaDirectory();
  if (!match || !dir) return missing();
  try {
    const path = join(dir, file);
    const info = await lstat(path);
    if (!info.isFile() || info.size > merchantPhotoLimits.bytes)
      return missing();
    const bytes = await readFile(path);
    // The name is the content hash, so a replaced or damaged file is refused rather than cached.
    if (
      createHash("sha256").update(bytes).digest("hex") !== match[1] ||
      !isMerchantPhotoFile(bytes)
    )
      return missing();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Length": String(bytes.length),
        "Content-Security-Policy": "default-src 'none'",
        "Content-Type": "image/webp",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return missing();
  }
}
