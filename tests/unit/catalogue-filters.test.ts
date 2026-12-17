import assert from "node:assert/strict";
import { test } from "node:test";
import { slug } from "../../packages/validation";
import { shopFilters } from "../../apps/storefront/lib/shop-filters";
import { settleWithin } from "../../apps/storefront/lib/settle";
import {
  inches,
  lengthGroups,
  shelfLeads,
  typicalFall,
  waveTexture,
} from "../../apps/storefront/lib/home-guide";

test("malformed or ambiguous categories never become a product request or a different category", () => {
  for (const category of [
    "Bad slug",
    " wigs ",
    "a--b",
    "a".repeat(101),
    "a".repeat(120) + "!",
    ["wigs", "extensions"],
  ]) {
    assert.equal(slug.safeParse(category).success, false);
    const filters = shopFilters({
      category,
      q: "A&B",
      texture: "Deep Wave",
      page: "4",
    });
    assert.equal(filters.params, null);
    assert.equal(filters.clearCategoryHref, "/shop?q=A%26B&texture=Deep+Wave");
  }
});

test("category recovery resets pagination only, while normal searches keep all filters", () => {
  const category = "a".repeat(100);
  assert.ok(slug.safeParse(category).success);
  const filters = shopFilters({
    category,
    q: "SYN-B",
    texture: "Curly",
    page: "3",
  });
  assert.deepEqual(Object.fromEntries(filters.params!), {
    category,
    q: "SYN-B",
    texture: "Curly",
    page: "3",
  });
  assert.equal(filters.clearCategoryHref, "/shop?q=SYN-B&texture=Curly");
  for (const value of ["", undefined]) {
    const all = shopFilters({ category: value });
    assert.equal(all.params?.toString(), "page=1");
    assert.equal(all.clearCategoryHref, "/shop");
  }
});

test("the wave campaign opens the catalogue's own wave texture, or none", () => {
  const names = (...n: string[]) => n.map((name) => ({ name }));
  assert.equal(waveTexture(names("Curly", "wave", "Body Wave")), "wave");
  assert.equal(
    waveTexture(names("Deep Wave", "Kinky Straight", "Body Wave")),
    "Body Wave",
  );
  assert.equal(waveTexture(names("Curly", "Wavy-ish", "Straight")), undefined);
  assert.equal(waveTexture([]), undefined);
});

test("the length guide compares exact in-stock options shortest first, naming shades of one length", () => {
  for (const [value, n] of [
    ["16 in", 16],
    [" 18 inches ", 18],
    ['22"', 22],
    ["12.5 in", 12.5],
  ] as const)
    assert.equal(inches(value), n);
  for (const value of ["1", "Long", "16 cm", "4 in", "60 in", 16, undefined])
    assert.equal(inches(value), undefined);
  const variant = (
    id: string,
    Length: string,
    price: string,
    available: number,
    Colour?: string,
  ) => ({
    id,
    sku: `SYN-${id}`,
    price,
    currency: "KES",
    available,
    attributes: { Texture: "Body Wave", Length, ...(Colour ? { Colour } : {}) },
  });
  const product = (id: string, variants: ReturnType<typeof variant>[]) => ({
    id,
    slug: `synthetic-${id}`,
    name: `Synthetic ${id}`,
    description: "",
    category: { id: "c", slug: "bundles", name: "Bundles" },
    media: [],
    variants,
  });
  const groups = lengthGroups([
    product("a", [
      variant("a20", "20 in", "90.00", 2),
      variant("a14b", "14 in", "70.00", 1, "1B"),
      variant("a14n", "14 in", "60.00", 4, "2"),
      variant("a10", "10 in", "40.00", 0),
    ]),
    product("b", [variant("b14", "14 in", "65.00", 3, "1B")]),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.options.map((o) => o.name)]),
    [
      ["14 in", ["Synthetic a", "Synthetic b"]],
      ["20 in", ["Synthetic a"]],
    ],
  );
  const [shade, single] = groups[0]!.options;
  assert.equal(shade!.price, "60.00");
  assert.equal(shade!.detail, "Body Wave · Colour 2 · Bundles");
  assert.match(
    shade!.href,
    /^\/shop\/synthetic-a\?variant=a14n&v=[0-9a-f]{16}$/,
  );
  assert.equal(single!.detail, "Body Wave · Bundles");
  assert.equal(
    lengthGroups([product("c", [variant("c", "Long", "1.00", 9)])]).length,
    0,
  );
  assert.equal(typicalFall(12), "around the shoulders");
  assert.equal(typicalFall(30), "towards the waist");
});

test("the unfiltered shelf leads with one in-stock product from each range before repeating", () => {
  const item = (
    id: string,
    category: string,
    Texture: string,
    available = 2,
  ) => ({
    id,
    slug: id,
    name: id,
    description: "",
    category: { id: category, slug: category, name: category },
    media: [],
    variants: [
      {
        id: `${id}-v`,
        sku: `SYN-${id}`,
        price: "10.00",
        currency: "KES",
        available,
        attributes: { Texture },
      },
    ],
  });
  // API name order puts neighbours together: two bobs, then two body-wave wigs. Body Wave is
  // already shown by the bundle, so the next wig lead is the curly one.
  const api = [
    item("bob-a", "wigs", "Straight"),
    item("bob-b", "wigs", "Straight"),
    item("body-a", "wigs", "Body Wave"),
    item("body-b", "wigs", "Body Wave"),
    item("bundle", "bundles", "Body Wave"),
    item("closure", "closures-and-frontals", "Straight"),
    item("sold-out", "crochet-hair", "Deep Wave", 0),
    item("curly", "wigs", "Curly"),
  ];
  assert.deepEqual(
    shelfLeads(api).map((p) => p.id),
    ["bob-a", "bundle", "closure", "curly"],
  );
  assert.deepEqual(
    shelfLeads([api[6]!, api[0]!]).map((p) => p.id),
    ["bob-a", "sold-out"],
  );
  assert.deepEqual(shelfLeads([]), []);
});

test("a page renders data that arrives within its short budget and streams only the slow or failed requests", async () => {
  const slow = new Promise<string>((resolve) =>
    setTimeout(() => resolve("late"), 1500),
  );
  const failed = Promise.reject(new Error("synthetic outage"));
  const started = performance.now();
  const settled = await settleWithin(60, {
    quick: Promise.resolve(["Straight", "Body wave"]),
    empty: Promise.resolve(null),
    slow,
    failed,
  });
  const waited = performance.now() - started;
  assert.ok(waited >= 50 && waited < 1000, `waited ${waited}ms`);
  assert.deepEqual(settled, {
    quick: { value: ["Straight", "Body wave"] },
    empty: { value: null },
  });
  // The failure still reaches whoever renders the request, through its own boundary.
  await assert.rejects(failed, /synthetic outage/);
  const prompt = performance.now();
  assert.deepEqual(await settleWithin(1000, { quick: Promise.resolve(1) }), {
    quick: { value: 1 },
  });
  assert.ok(performance.now() - prompt < 500, "no wait once everything is in");
});
