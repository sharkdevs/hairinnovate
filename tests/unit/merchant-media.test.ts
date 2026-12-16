import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  catalogueSnapshotDate,
  isCatalogueImage,
  isMerchantPhoto,
  isMerchantPhotoFile,
  isSimpleLossyWebp,
  webpSize,
} from "../../packages/shared";
import { cookieName } from "../../apps/storefront/lib/preview-scope";
import { GET } from "../../apps/storefront/app/photos/merchant/[file]/route";
import {
  isHairProduct,
  textureCover,
} from "../../apps/storefront/components/texture-studies";

// A complete synthetic 2×2 lossy WebP (one VP8 key frame), the format staged photos use.
const photo = Buffer.from(
  "UklGRigAAABXRUJQVlA4IBwAAAAwAQCdASoCAAIAA4BaJZQAA3AA/teV3vdEvAAA",
  "base64",
);
// A complete 1×1 lossless WebP: a real image, but not a staged format.
const lossless = Buffer.from(
  "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==",
  "base64",
);
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const resized = (riff: number, bytes: Buffer) => {
  bytes.writeUInt32LE(riff, 4);
  return bytes;
};

// The lossy photo declaring another frame size.
function declaring(width: number, height: number) {
  const bytes = Buffer.from(photo);
  bytes.writeUInt16LE(width, 26);
  bytes.writeUInt16LE(height, 28);
  return bytes;
}
// An extended-format header declaring a canvas, with no image after it.
function headerOnly(width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(22, 4);
  bytes.write("WEBPVP8X", 8, "ascii");
  bytes.writeUInt32LE(10, 16);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

test("only an imported content-hash path counts as a merchant photo", () => {
  const hash = "a".repeat(64);
  assert.equal(isMerchantPhoto(`/photos/merchant/${hash}.webp`), true);
  assert.equal(isCatalogueImage(`/photos/merchant/${hash}.webp`), true);
  for (const path of [
    `/photos/merchant/${"a".repeat(63)}.webp`,
    `/photos/merchant/${"A".repeat(64)}.webp`,
    `/photos/merchant/${hash}.png`,
    `/photos/merchant/../${hash}.webp`,
    `/photos/merchant/x/${hash}.webp`,
    `photos/merchant/${hash}.webp`,
    `/photos/merchant/${hash}.webp?v=1`,
    `/photos/catalogue/${hash}.webp`,
  ]) {
    assert.equal(isMerchantPhoto(path), false, path);
    assert.equal(isCatalogueImage(path), false, path);
  }
});

test("a staged photo must be one whole static lossy frame within the preview limits", () => {
  assert.deepEqual(webpSize(photo), { width: 2, height: 2 });
  assert.equal(isSimpleLossyWebp(photo), true);
  assert.equal(isMerchantPhotoFile(photo), true);
  assert.equal(isMerchantPhotoFile(declaring(1600, 900)), true);
  assert.equal(isMerchantPhotoFile(declaring(1601, 900)), false);
  assert.equal(isMerchantPhotoFile(declaring(900, 1601)), false);

  // Dimensions alone are not an image: a header-only canvas is refused.
  assert.deepEqual(webpSize(headerOnly(1440, 1440)), {
    width: 1440,
    height: 1440,
  });
  assert.equal(isMerchantPhotoFile(headerOnly(1440, 1440)), false);
  // A real image in a format the preview doesn't stage is refused too.
  assert.deepEqual(webpSize(lossless), { width: 1, height: 1 });
  assert.equal(isMerchantPhotoFile(lossless), false);

  // Truncation is refused whether or not the outer length was patched to match.
  const cut = photo.subarray(0, photo.length - 4);
  assert.equal(webpSize(cut), null);
  assert.equal(isMerchantPhotoFile(cut), false);
  assert.equal(
    isMerchantPhotoFile(resized(cut.length - 8, Buffer.from(cut))),
    false,
  );
  // A frame chunk shorter than its own first partition.
  const short = Buffer.from(photo.subarray(0, 32));
  short.writeUInt32LE(12, 16);
  assert.equal(isMerchantPhotoFile(resized(short.length - 8, short)), false);
  // Trailing chunks (metadata, animation) and an inter frame are refused.
  const trailing = Buffer.concat([photo, Buffer.from("EXIF\0\0\0\0")]);
  assert.equal(
    isMerchantPhotoFile(resized(trailing.length - 8, trailing)),
    false,
  );
  const inter = Buffer.from(photo);
  inter[20] |= 1;
  assert.equal(isMerchantPhotoFile(inter), false);
  const hidden = Buffer.from(photo);
  hidden[20] &= ~0x10;
  assert.equal(isMerchantPhotoFile(hidden), false);
  const other = Buffer.from(photo);
  other.write("WEBQ", 8, "ascii");
  assert.equal(webpSize(other), null);
  assert.equal(isMerchantPhotoFile(other), false);
  // Within the frame limits but larger than a staged file may be.
  const padding = 400_000;
  const large = Buffer.concat([photo, Buffer.alloc(padding)]);
  large.writeUInt32LE(large.length - 8, 4);
  large.writeUInt32LE(28 + padding, 16);
  assert.equal(isSimpleLossyWebp(large), true);
  assert.equal(isMerchantPhotoFile(large), false);
});

test("preview cookies are scoped to a valid dated snapshot; a bad date refuses to start", () => {
  const saved = {
    APP_ENV: process.env.APP_ENV,
    CATALOGUE_SNAPSHOT_DATE: process.env.CATALOGUE_SNAPSHOT_DATE,
  };
  try {
    process.env.APP_ENV = "local";
    delete process.env.CATALOGUE_SNAPSHOT_DATE;
    assert.equal(cookieName("campaign"), "hi_campaign");
    assert.equal(cookieName("cart"), "hi_cart");
    process.env.CATALOGUE_SNAPSHOT_DATE = "";
    assert.equal(cookieName("campaign"), "hi_campaign");
    process.env.CATALOGUE_SNAPSHOT_DATE = "2026-11-18";
    assert.equal(cookieName("campaign"), "hi_20261118_campaign");
    assert.equal(cookieName("cart"), "hi_20261118_cart");
    // A typo must not leave merchant data labelled as the synthetic pilot.
    for (const invalid of ["2026-02-30", "18-11-2026", "2026-11-18T00:00Z"])
      assert.throws(
        () =>
          catalogueSnapshotDate({
            APP_ENV: "local",
            CATALOGUE_SNAPSHOT_DATE: invalid,
          }),
        /calendar date/,
        invalid,
      );
    for (const env of ["production", "staging", undefined])
      assert.throws(
        () =>
          catalogueSnapshotDate({
            APP_ENV: env,
            CATALOGUE_SNAPSHOT_DATE: "2026-11-18",
          }),
        /local or test/,
        env,
      );
    assert.equal(catalogueSnapshotDate({ APP_ENV: "production" }), null);
  } finally {
    for (const [key, value] of Object.entries(saved))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
});

test("the shop serves a staged photo only in a local or test preview with a matching hash", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hi-merchant-"));
  const saved = {
    APP_ENV: process.env.APP_ENV,
    MERCHANT_MEDIA_DIR: process.env.MERCHANT_MEDIA_DIR,
  };
  const fetchFile = async (file: string) =>
    GET(new Request(`http://shop.test/photos/merchant/${file}`), {
      params: Promise.resolve({ file }),
    });
  try {
    const name = `${sha(photo)}.webp`;
    await writeFile(join(dir, name), photo);
    // Right name, wrong bytes: a replaced file must not be served as the original.
    const stale = `${sha(Buffer.from("other"))}.webp`;
    await writeFile(join(dir, stale), photo);
    const text = Buffer.from("not a photo");
    await writeFile(join(dir, `${sha(text)}.webp`), text);
    const header = headerOnly(1440, 1440);
    await writeFile(join(dir, `${sha(header)}.webp`), header);

    process.env.APP_ENV = "local";
    process.env.MERCHANT_MEDIA_DIR = dir;
    const served = await fetchFile(name);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/webp");
    assert.equal(served.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      served.headers.get("content-security-policy"),
      "default-src 'none'",
    );
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), photo);

    for (const file of [
      stale,
      `${sha(text)}.webp`,
      `${sha(header)}.webp`,
      `${"b".repeat(64)}.webp`,
      `..%2F${name}`,
      name.toUpperCase(),
    ]) {
      const refused = await fetchFile(file);
      assert.equal(refused.status, 404, file);
      assert.equal(refused.headers.get("cache-control"), "no-store");
    }

    process.env.APP_ENV = "test";
    assert.equal((await fetchFile(name)).status, 200);
    for (const env of ["production", "staging", ""]) {
      process.env.APP_ENV = env;
      assert.equal((await fetchFile(name)).status, 404, env || "unset");
    }
    process.env.APP_ENV = "local";
    process.env.MERCHANT_MEDIA_DIR = "relative/media";
    assert.equal((await fetchFile(name)).status, 404);
    delete process.env.MERCHANT_MEDIA_DIR;
    assert.equal((await fetchFile(name)).status, 404);
  } finally {
    for (const [key, value] of Object.entries(saved))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    await rm(dir, { recursive: true, force: true });
  }
});

test("texture shortcuts and stand-in pictures never show hair for a tool", () => {
  const photo = `/photos/merchant/${"c".repeat(64)}.webp`;
  assert.equal(
    textureCover("Straight", photo),
    "/photos/textures/straight.webp",
  );
  assert.equal(textureCover("body wave"), "/photos/textures/wave.webp");
  assert.equal(textureCover("Kinky Straight"), "/photos/textures/yaki.webp");
  // The catalogue's own photo beats the nearest studio portrait.
  assert.equal(textureCover("Deep Wave", photo), photo);
  assert.equal(textureCover("Deep Wave"), "/photos/textures/wave.webp");
  assert.equal(textureCover("Afro Kinky"), undefined);

  const variant = (attributes: Record<string, string>) =>
    ({ attributes }) as never;
  const product = (slug: string, attributes: Record<string, string> = {}) => ({
    category: { slug } as never,
    variants: [variant(attributes)],
  });
  assert.equal(isHairProduct(product("wigs")), true);
  assert.equal(isHairProduct(product("crochet-hair")), true);
  assert.equal(isHairProduct(product("styling-tools")), false);
  assert.equal(
    isHairProduct(product("styling-tools", { Length: "12 in" })),
    false,
  );
  assert.equal(
    isHairProduct(product("accessories", { Texture: "Straight" })),
    true,
  );
});
