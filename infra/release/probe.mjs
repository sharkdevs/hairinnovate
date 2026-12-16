import assert from "node:assert/strict";

const role = process.argv[2];
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";
const signal = AbortSignal.timeout(8000);
async function get(url, expected = 200) {
  const response = await fetch(url, { signal, redirect: "error" });
  assert.equal(response.status, expected);
  return response;
}

try {
  const health = await get(`${api}/health`);
  assert.ok(health.headers.has("x-request-id"));
  assert.ok((await health.json()).status === "ok");
  if (role === "storefront" || role === "smoke") {
    const shop = "http://127.0.0.1:3100";
    const page = await (await get(`${shop}/`)).text();
    const empty = page.includes("No matching products");
    assert.ok(
      page.includes("studio-home") &&
        !page.includes("catalogue-warning") &&
        (empty || page.includes("product-grid")),
    );
    if (role === "smoke") {
      assert.ok(empty);
      for (const asset of [
        "/brand/hair-innovate-mark.svg",
        "/brand/hair-innovate-icon.svg",
        "/photos/campaign/trio-wide.webp",
        "/photos/catalogue/assortment.webp",
      ]) {
        const response = await get(`${shop}${asset}`);
        assert.ok((await response.arrayBuffer()).byteLength > 0);
      }
      const catalogue = await (await get(`${api}/store/products`)).json();
      assert.ok(catalogue.total === 0 && catalogue.items.length === 0);
      await get(`${api}/admin/dashboard`, 401);
    }
  } else if (role === "erp") {
    const login = await get("http://127.0.0.1:3101/login");
    assert.ok((await login.text()).includes("Staff access"));
  } else {
    assert.equal(role, "api");
  }
  console.log(`${role} probe passed`);
} catch (error) {
  console.error(`${role} probe failed: ${error.name}`);
  process.exitCode = 1;
}
