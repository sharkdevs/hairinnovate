import { strict as assert } from "node:assert";
import { test } from "node:test";
import { optionHref } from "@hair/shared";
import { withRevision } from "@hair/shared/option-revision";
import { storefrontOrigin } from "../../packages/config";
import { availableLinks } from "../../apps/erp/lib/product-links";
import { catalogueCard } from "../../apps/storefront/lib/catalogue-selection";
import {
  initialChoice,
  shareText,
} from "../../apps/storefront/lib/variant-sharing";
import { byLength } from "../../apps/storefront/lib/hair-length";
import {
  advertisedOption,
  labelledOptions,
  moneyText,
  optionCount,
  stockText,
} from "../../apps/storefront/lib/option-label";

const first = {
  id: "first",
  sku: "SYN-A",
  price: "30.00",
  currency: "KES",
  available: 2,
  attributes: { Texture: "Straight", Length: "10 in" },
  revision: "a",
};
const second = {
  ...first,
  id: "second",
  sku: "SYN-B",
  revision: "b",
  attributes: { Texture: "Curly", Length: "18 in" },
};
test("the desk only accepts an explicit public HTTPS shop origin in release environments", () => {
  const shop = "https://shop.example.test";
  assert.equal(storefrontOrigin("production", `${shop}/`), shop);
  assert.equal(storefrontOrigin("staging", `${shop}:8443`), `${shop}:8443`);
  for (const value of [
    undefined,
    "not a URL",
    "http://shop.example.test",
    "https://localhost:3100",
    "https://127.0.0.1",
    "https://[::1]",
    "https://shop.localhost",
    "https://user:pass@shop.example.test",
    "https://shop.example.test:65536",
    `${shop}/shop`,
    `${shop}/..`,
    `${shop}?ref=private`,
    `${shop}#`,
    `${shop}\\other`,
  ])
    assert.equal(storefrontOrigin("production", value), null);
  assert.equal(storefrontOrigin(undefined, shop), null);
});
test("local and test product links require a configured loopback shop", () => {
  for (const env of ["local", "test"]) {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      const shop = `http://${host}:3100`;
      assert.equal(storefrontOrigin(env, shop), shop);
    }
    for (const value of [
      undefined,
      "http://localhost.example.test:3100",
      "http://127.0.0.1:3100?order=private",
      "https://shop.example.test",
    ])
      assert.equal(storefrontOrigin(env, value), null);
  }
});
test("exact links remain compatible across surfaces, stock changes and attribute ordering", () => {
  const option = withRevision("Studio piece", {
    ...second,
    attributes: { Length: "18 in", Texture: "Curly" },
    available: 1,
  });
  const link = optionHref("studio-piece", option, "https://shop.example.test");
  assert.equal(
    link,
    "https://shop.example.test/shop/studio-piece?variant=second&v=88a803641541fbfa",
  );
  assert.deepEqual(
    initialChoice(
      [withRevision("Studio piece", second)],
      Object.fromEntries(new URL(link).searchParams),
    ),
    { id: second.id, notice: "" },
  );
});
test("the desk offers only in-stock options and copies the same public URL as the shop", () => {
  const shop = "https://shop.example.test";
  const product = {
    id: "piece",
    name: "Studio piece",
    slug: "studio-piece",
    description: "Not needed in the handoff",
    category: { id: "cat", name: "Wigs", slug: "wigs" },
    media: [],
    variants: [{ ...first, available: 0 }, second],
  };
  const option = withRevision(product.name, second);
  assert.deepEqual(availableLinks([product], shop), [
    {
      name: product.name,
      sku: second.sku,
      description: "Texture: Curly · Length: 18 in",
      price: second.price,
      currency: second.currency,
      link: shareText(shop, product.slug, product.name, option).link,
    },
  ]);
  assert.deepEqual(
    availableLinks(
      [{ ...product, variants: [{ ...second, available: -1 }] }],
      shop,
    ),
    [],
  );
});
test("exact SKU cards carry the displayed option to detail, even with a cheaper option of the same texture", () => {
  const variants = [
    {
      ...first,
      sku: "SYN-B-SHORT",
      attributes: { Texture: "Curly", Length: "10 in" },
    },
    { ...second, price: "48.50" },
  ];
  const product = {
    id: "piece",
    slug: "studio-piece",
    name: "Studio piece",
    description: "",
    category: { id: "cat", name: "Wigs", slug: "wigs" },
    media: [],
    variants,
  };
  const card = catalogueCard(product, "Curly", " syn-b ");
  assert.deepEqual(card.product.variants, [variants[1]]);
  const url = new URL(card.href, "https://example.test");
  const query = Object.fromEntries(url.searchParams);
  const options = variants.map((v) => withRevision(product.name, v));
  assert.equal(
    shareText(url.origin, product.slug, product.name, options[1]!).link,
    url.href,
  );
  assert.deepEqual(initialChoice(options, query), {
    id: second.id,
    notice: "",
  });
  const repriced = withRevision(product.name, {
    ...variants[1]!,
    price: "60.00",
  });
  assert.equal(initialChoice([options[0]!, repriced], query).id, undefined);
  assert.match(
    initialChoice([options[0]!], query).notice,
    /no longer available/i,
  );
  assert.equal(
    catalogueCard(product, "Curly", "studio").href,
    "/shop/studio-piece?texture=Curly",
  );
  assert.equal(catalogueCard(product).href, "/shop/studio-piece");
});
test("shared variant wins over texture suggestions; missing, changed and sold-out selections never select a substitute", () => {
  const options = [first, second];
  assert.equal(
    initialChoice(options, { variant: "second", v: "b", texture: "Straight" })
      .id,
    second.id,
  );
  for (const variant of ["other", "", ["first", "second"]])
    assert.deepEqual(initialChoice(options, { variant }).id, undefined);
  assert.match(
    initialChoice(options, { variant: "second", v: "a" }).notice,
    /changed/i,
  );
  assert.equal(
    initialChoice(options, { variant: "second", v: "a" }).id,
    undefined,
  );
  const sold = initialChoice([first, { ...second, available: 0 }], {
    variant: "second",
    v: "b",
  });
  assert.equal(sold.id, "second");
  assert.match(sold.notice, /unavailable/i);
});
test("a plain product view starts on the advertised price, and lengths read shortest first", () => {
  const at = (id: string, length: string, price: string, available = 3) => ({
    ...first,
    id,
    sku: `SYN-${id}`,
    revision: id,
    price,
    available,
    attributes: { Texture: "Straight", Length: length },
  });
  // The API's stable SKU order is arbitrary: 20, 22, 16, 14 inches.
  const api = [
    at("l20", "20 in", "9500.00"),
    at("l22", "22 in", "10500.00"),
    at("l16", "16 in", "7500.00"),
    at("l14", "14 in", "6500.00", 0),
  ];
  assert.deepEqual(
    byLength(api).map((o) => o.id),
    ["l14", "l16", "l20", "l22"],
  );
  assert.deepEqual(
    api.map((o) => o.id),
    ["l20", "l22", "l16", "l14"],
  );
  assert.equal(initialChoice(api, {}).id, "l16");
  assert.equal(initialChoice(api, { texture: "straight" }).id, "l16");
  assert.equal(initialChoice(api, { variant: "l22", v: "l22" }).id, "l22");
  const soldOut = initialChoice(api, { variant: "l14", v: "l14" });
  assert.equal(soldOut.id, "l14");
  assert.match(soldOut.notice, /unavailable/i);
  const unmeasured = [
    { ...first, attributes: { Length: "Long" } },
    { ...second, attributes: { Length: "12 in" } },
  ];
  assert.deepEqual(byLength(unmeasured), unmeasured);
});
test("the public enquiry contains only the named option and clean selection URL", () => {
  const { link, enquiry } = shareText(
    "http://localhost:3100/shop/old?private=secret#bag",
    "sample-wig",
    "Sample wig",
    second,
  );
  assert.equal(
    link,
    "http://localhost:3100/shop/sample-wig?variant=second&v=b",
  );
  assert.match(enquiry, /Sample wig.*Texture: Curly.*Length: 18 in.*SYN-B/s);
  assert.ok(enquiry.endsWith(link));
  assert.doesNotMatch(enquiry, /private|secret|#bag/);
});

test("a one-click option is named in full and is the cheapest available one; sold-out options are never chosen silently", () => {
  const option = (
    id: string,
    price: string,
    available: number,
    attributes: Record<string, string> = {},
  ) => ({
    id,
    sku: `SYN-${id}`,
    price,
    currency: "KES",
    available,
    attributes,
  });
  const options = labelledOptions([
    option("long", "130.00", 4, { Length: "18 inch", Colour: "Natural black" }),
    option("short", "110.00", 0, {
      Length: "14 inch",
      Colour: "Natural black",
    }),
    option("twin", "130.00", 2, { Length: "18 inch", Colour: "Natural black" }),
    option("plain", "90.00", 1),
  ]);
  assert.deepEqual(
    options.map((o) => [o.id, o.label]),
    [
      ["short", "Length: 14 inch · Colour: Natural black"],
      ["long", "Length: 18 inch · Colour: Natural black (SYN-long)"],
      ["twin", "Length: 18 inch · Colour: Natural black (SYN-twin)"],
      ["plain", "Standard option"],
    ],
  );
  assert.equal(advertisedOption(options)?.id, "plain");
  assert.equal(advertisedOption(options.slice(0, 3))?.id, "long");
  assert.equal(advertisedOption([options[0]!]), undefined);
  assert.equal(moneyText("1250000.5", "KES"), "KSh 1,250,000.50");
  assert.equal(moneyText("110.00", "KES"), "KSh 110.00");
  assert.equal(stockText(0), "unavailable");
  assert.equal(stockText(3), "3 available");
  assert.equal(stockText(3, "18 Nov"), "3 counted 18 Nov");
});

test("option lists show only what tells options apart, so a narrow card never hides the difference", () => {
  const option = (id: string, attributes: Record<string, string>) => ({
    id,
    sku: `SYN-${id}`,
    price: "100.00",
    currency: "KES",
    available: 1,
    attributes,
  });
  assert.deepEqual(
    labelledOptions([
      option("b", { Texture: "Straight", Length: "18 in" }),
      option("a", { Texture: "Straight", Length: "14 in" }),
      option("c", { Texture: "Straight", Length: "18 in" }),
    ]).map((o) => [o.short, o.label]),
    [
      ["14 in", "Texture: Straight · Length: 14 in"],
      ["18 in (SYN-b)", "Texture: Straight · Length: 18 in (SYN-b)"],
      ["18 in (SYN-c)", "Texture: Straight · Length: 18 in (SYN-c)"],
    ],
  );
  assert.deepEqual(
    labelledOptions([option("only", { Length: "14 in" })]).map((o) => o.short),
    ["Length: 14 in"],
  );
  const lengths = [
    option("a", { Texture: "Straight", Length: "14 in" }),
    option("b", { Texture: "Straight", Length: "18 in" }),
  ];
  assert.equal(optionCount(lengths), "2 lengths");
  assert.equal(
    optionCount([
      ...lengths,
      option("c", { Texture: "Curly", Length: "18 in" }),
    ]),
    "3 options",
  );
});
