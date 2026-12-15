exports.availableQuantity = (balance) =>
  balance.onHand - balance.reserved - balance.unavailable;
exports.isStudioIllustration = (value) =>
  typeof value === "string" &&
  /^\/illustrations\/(wave|straight|curly|yaki)\.svg$/.test(value);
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
exports.canonicalPhone = (value) => {
  if (typeof value !== "string" || value.length > 48) return null;
  const digits = value.trim().replace(/[\s()-]/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (digits.startsWith("+254"))
    return /^\+254[17]\d{8}$/.test(digits) ? digits : null;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
};
