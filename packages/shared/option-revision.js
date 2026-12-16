const { createHash } = require("node:crypto");

exports.withRevision = (name, option) => {
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        name,
        option.sku,
        Object.entries(option.attributes).sort(([a], [b]) =>
          a.localeCompare(b),
        ),
        option.price,
        option.currency,
      ]),
    )
    .digest("hex")
    .slice(0, 16);
  return { ...option, revision };
};
