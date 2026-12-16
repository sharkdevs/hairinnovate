exports.availableQuantity = (balance) =>
  balance.onHand - balance.reserved - balance.unavailable;
exports.isStudioIllustration = (value) =>
  typeof value === "string" &&
  /^\/illustrations\/(wave|straight|curly|yaki)\.svg$/.test(value);
exports.manualChannels = Object.freeze({
  WHATSAPP_MANUAL: "WhatsApp",
  FACEBOOK_MANUAL: "Facebook",
  INSTAGRAM_MANUAL: "Instagram",
  TIKTOK_MANUAL: "TikTok",
  X_MANUAL: "X",
  PHONE_MANUAL: "Phone",
  EMAIL_MANUAL: "Email",
  SHOWROOM_MANUAL: "Showroom",
});
// A processed local preview photo, named by the SHA-256 of its bytes; never a general path.
// The dated catalogue snapshot a local preview shows (CATALOGUE_SNAPSHOT_DATE), or null for the
// synthetic pilot. A value that is set but not a calendar date, or set outside a local or test
// preview, is refused: a merchant preview must never fall back to calling its data synthetic.
exports.catalogueSnapshotDate = (env) => {
  const raw = env.CATALOGUE_SNAPSHOT_DATE;
  if (raw === undefined || raw === "") return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00Z`)
    : null;
  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== raw
  )
    throw new Error(
      "CATALOGUE_SNAPSHOT_DATE must be a calendar date (YYYY-MM-DD).",
    );
  if (!["local", "test"].includes(env.APP_ENV ?? ""))
    throw new Error(
      "A dated catalogue preview runs only with APP_ENV=local or test.",
    );
  return raw;
};
exports.isMerchantPhoto = (value) =>
  typeof value === "string" &&
  /^\/photos\/merchant\/[0-9a-f]{64}\.webp$/.test(value);
exports.merchantPhotoLimits = Object.freeze({ bytes: 400000, pixels: 1600 });
// Width and height declared by a WebP file whose RIFF length matches, or null for anything else.
// This reads the header only; it does not show that the file holds a whole image.
exports.webpSize = (bytes) => {
  if (!(bytes instanceof Uint8Array) || bytes.length < 30) return null;
  const ascii = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  const u32 = (at) =>
    (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) +
    bytes[at + 3] * 0x1000000;
  const u24 = (at) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
  if (
    ascii(0, 4) !== "RIFF" ||
    ascii(8, 4) !== "WEBP" ||
    u32(4) + 8 !== bytes.length
  )
    return null;
  const chunk = ascii(12, 4);
  if (chunk === "VP8 ") {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a)
      return null;
    return {
      width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
      height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
    };
  }
  if (chunk === "VP8L") {
    if (bytes[20] !== 0x2f) return null;
    return {
      width: 1 + (((bytes[22] & 0x3f) << 8) | bytes[21]),
      height:
        1 + (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | (bytes[22] >> 6)),
    };
  }
  if (chunk === "VP8X") return { width: 1 + u24(24), height: 1 + u24(27) };
  return null;
};
// Whether bytes are one static lossy WebP: a single shown VP8 key frame whose chunk fills the file.
// Header-only, extended, animated, lossless and inconsistently sized files are refused. Only a
// decoder can prove the compressed data is whole; staging decodes each processed photo first.
exports.isSimpleLossyWebp = (bytes) => {
  if (!(bytes instanceof Uint8Array) || bytes.length < 30) return false;
  const ascii = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  const u32 = (at) =>
    (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) +
    bytes[at + 3] * 0x1000000;
  if (
    ascii(0, 4) !== "RIFF" ||
    ascii(8, 8) !== "WEBPVP8 " ||
    u32(4) + 8 !== bytes.length
  )
    return false;
  const length = u32(16);
  if (length < 10 || 20 + length + (length & 1) !== bytes.length) return false;
  const tag = bytes[20] | (bytes[21] << 8) | (bytes[22] << 16);
  const keyFrame = (tag & 1) === 0,
    version = (tag >> 1) & 7,
    shown = (tag >> 4) & 1,
    firstPartition = tag >>> 5;
  return (
    keyFrame &&
    version <= 3 &&
    shown === 1 &&
    firstPartition > 0 &&
    10 + firstPartition <= length &&
    bytes[23] === 0x9d &&
    bytes[24] === 0x01 &&
    bytes[25] === 0x2a
  );
};
// Whether processed bytes fit the merchant preview format and limits; the caller checks the content hash.
exports.isMerchantPhotoFile = (bytes) => {
  if (!exports.isSimpleLossyWebp(bytes)) return false;
  const size = exports.webpSize(bytes);
  const { bytes: most, pixels } = exports.merchantPhotoLimits;
  return (
    !!size &&
    bytes.length <= most &&
    size.width > 0 &&
    size.height > 0 &&
    size.width <= pixels &&
    size.height <= pixels
  );
};
exports.isCatalogueImage = (value) => {
  if (exports.isStudioIllustration(value)) return true;
  if (exports.isMerchantPhoto(value)) return true;
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
};
exports.mediaForTexture = (media, texture) =>
  media.filter(
    ({ url }) =>
      exports.isCatalogueImage(url) &&
      (!texture ||
        !exports.isStudioIllustration(url) ||
        url === `/illustrations/${texture.toLowerCase()}.svg`),
  );
exports.describeOptions = (attributes) =>
  Object.entries(attributes)
    .map(([name, value]) => `${name}: ${value}`)
    .join(" · ");
exports.optionHref = (slug, option, origin) => {
  const path = `/shop/${encodeURIComponent(slug)}?${new URLSearchParams({
    variant: option.id,
    v: option.revision,
  })}`;
  return origin === undefined
    ? path
    : new URL(path, new URL(origin).origin).href;
};
exports.canonicalPhone = (value) => {
  if (typeof value !== "string" || value.length > 48) return null;
  const digits = value.trim().replace(/[\s()-]/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (digits.startsWith("+254"))
    return /^\+254[17]\d{8}$/.test(digits) ? digits : null;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
};
// Conservative public landing labels for campaign context; never a path, slug or query.
exports.campaignLandingPages = Object.freeze([
  "home",
  "catalogue",
  "product",
  "services",
  "contact",
]);
exports.isReferralDomain = (value) =>
  typeof value === "string" &&
  value.length <= 120 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(
    value,
  );
// Host name only: drops scheme, credentials, port, path, query and fragment.
exports.referralHost = (value) => {
  if (typeof value !== "string" || value.length > 2048) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return exports.isReferralDomain(host) ? host : null;
};
