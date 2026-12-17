/** Code of the shop's online stock location; unset or empty selects the synthetic pilot shop. */
export const pilotLocationCode = () =>
  process.env.PILOT_LOCATION_CODE || "NBO-SHOP";
