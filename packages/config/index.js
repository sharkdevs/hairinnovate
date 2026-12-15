exports.CURRENCY = "KES";
exports.TIMEZONE = "Africa/Nairobi";
exports.whatsAppSimulationEnabled = (environment) =>
  environment === "local" || environment === "test";
