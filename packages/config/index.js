exports.CURRENCY = "KES";
exports.TIMEZONE = "Africa/Nairobi";
exports.whatsAppSimulationEnabled = (environment) =>
  environment === "local" || environment === "test";

exports.buyerSettingsEnabled = (env) => {
  const database = URL.parse(env.DATABASE_URL ?? "");
  return (
    ["local", "test"].includes(env.APP_ENV) &&
    env.NODE_ENV !== "production" &&
    !env.CATALOGUE_SNAPSHOT_DATE &&
    !env.MERCHANT_MEDIA_DIR &&
    !!database &&
    ["postgresql:", "postgres:"].includes(database.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) &&
    !database.search &&
    database.pathname ===
      (env.APP_ENV === "test" ? "/hair_test" : "/hair_local")
  );
};

const loopback =
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?\/?$/i;
const publicShop =
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?\/?$/i;

exports.storefrontOrigin = (environment, value) => {
  if (!value || value.length > 300) return null;
  const url = URL.parse(value);
  if (!url || url.port === "0") return null;
  if (environment === "local" || environment === "test")
    return loopback.test(value) ? url.origin : null;
  if (environment !== "staging" && environment !== "production") return null;
  return publicShop.test(value) && !url.hostname.endsWith(".localhost")
    ? url.origin
    : null;
};
