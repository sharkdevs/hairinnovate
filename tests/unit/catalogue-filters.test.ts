import assert from "node:assert/strict";
import { test } from "node:test";
import { slug } from "../../packages/validation";
import { shopFilters } from "../../apps/storefront/lib/shop-filters";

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
