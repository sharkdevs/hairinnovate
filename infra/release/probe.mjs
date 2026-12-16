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
    const erp = "http://127.0.0.1:3101";
    const login = await (await get(`${erp}/login`)).text();
    assert.ok(login.includes("Staff access") && login.includes("Welcome back"));
    const served = async (path, type) => {
      const response = await get(`${erp}${path}`);
      assert.ok(response.headers.get("content-type")?.startsWith(type), path);
      assert.ok((await response.arrayBuffer()).byteLength > 0, path);
    };
    // The page names its brand mark and icons; the sign-in photo and the self-hosted face come
    // from its stylesheets, so a missing public folder or font fails here rather than in a browser.
    for (const [path, type] of [
      ["/brand/hair-innovate-mark.svg", "image/svg+xml"],
      ["/brand/hair-innovate-icon.svg", "image/svg+xml"],
      ["/brand/icon-32.png", "image/png"],
      ["/brand/apple-touch-icon.png", "image/png"],
    ]) {
      assert.ok(login.includes(path), path);
      await served(path, type);
    }
    const sheets = [
      ...new Set(login.match(/\/_next\/static\/[^"'\s]+\.css/g) ?? []),
    ];
    assert.ok(sheets.length > 0);
    let css = "",
      face;
    for (const sheet of sheets) {
      const text = await (await get(`${erp}${sheet}`)).text();
      const latin = /url\(([^)]*manrope-latin-wght-normal[^)]*\.woff2)\)/.exec(
        text,
      );
      if (latin) face ??= new URL(latin[1], `${erp}${sheet}`).pathname;
      css += text;
    }
    assert.ok(
      css.includes("Manrope Variable") && css.includes("/staff-fitting.webp"),
    );
    await served("/staff-fitting.webp", "image/webp");
    assert.ok(face);
    await served(face, "font/woff2");
  } else {
    assert.equal(role, "api");
  }
  console.log(`${role} probe passed`);
} catch (error) {
  console.error(`${role} probe failed: ${error.name}`);
  process.exitCode = 1;
}
