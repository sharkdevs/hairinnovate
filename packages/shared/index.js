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
exports.isCatalogueImage = (value) => {
  if (exports.isStudioIllustration(value)) return true;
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
exports.canonicalPhone = (value) => {
  if (typeof value !== "string" || value.length > 48) return null;
  const digits = value.trim().replace(/[\s()-]/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (digits.startsWith("+254"))
    return /^\+254[17]\d{8}$/.test(digits) ? digits : null;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
};
