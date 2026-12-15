import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  campaignTags,
  landingCampaign,
  landingPage,
  storedCampaign,
} from "../../apps/storefront/lib/attribution";

const tagged = (query: string) => new URLSearchParams(query);
const visit = (
  pathname: string,
  query: string,
  referer: string | null = null,
  current?: string,
) =>
  landingCampaign({
    pathname,
    search: tagged(query),
    referer,
    host: "shop.synthetic.example",
    current,
  });

test("only approved public surfaces get a conservative landing label", () => {
  assert.deepEqual(
    ["/", "/shop", "/shop/sample-studio-wig", "/services", "/contact"].map(
      landingPage,
    ),
    ["home", "catalogue", "product", "services", "contact"],
  );
  for (const path of [
    "/cart",
    "/checkout",
    "/checkout/trade",
    "/account",
    "/track",
    "/services/status",
    "/shop/a/b",
    "/about",
  ])
    assert.equal(landingPage(path), undefined, path);
});

test("explicit tags on a landing record the label and the bare referral host, never a URL, query or credential", () => {
  const campaign = visit(
    "/shop/sample-studio-wig",
    "utm_source=newsletter&utm_medium=email&utm_campaign=spring&utm_content=hero-link&utm_term=wave%20wig&code=SECRET",
    "https://user:pass@News.Synthetic-Referrer.example:8443/article?id=7&token=x#top",
  );
  assert.deepEqual(campaign, {
    source: "newsletter",
    medium: "email",
    campaign: "spring",
    content: "hero-link",
    term: "wave wig",
    landingPage: "product",
    referralDomain: "news.synthetic-referrer.example",
  });
  assert.doesNotMatch(
    JSON.stringify(campaign),
    /SECRET|user|pass|8443|article|token|https?:|[?#=@]/,
  );
});

test("untagged, non-landing, phone-shaped and same-site visits add no context", () => {
  assert.equal(visit("/", "", "https://social.synthetic.example/"), undefined);
  assert.equal(visit("/cart", "utm_source=newsletter"), undefined);
  assert.equal(visit("/", "utm_term=0712%20345%20678"), undefined);
  assert.deepEqual(
    campaignTags(() => "+254712345678"),
    undefined,
  );
  for (const referer of [
    "https://shop.synthetic.example/shop",
    "http://127.0.0.1:3100/",
    "http://localhost/",
    "android-app://com.synthetic.app/",
    "not a url",
  ])
    assert.deepEqual(visit("/", "utm_source=newsletter", referer), {
      source: "newsletter",
      landingPage: "home",
    });
});

test("repeat landings with the same tags keep the first landing; new tags start a new context", () => {
  const first = visit(
    "/",
    "utm_source=newsletter&utm_campaign=spring",
    "https://mail.synthetic.example/",
  );
  const cookie = JSON.stringify(first);
  assert.equal(
    visit("/shop", "utm_source=newsletter&utm_campaign=spring", null, cookie),
    undefined,
  );
  assert.deepEqual(
    visit("/contact", "utm_source=social&utm_campaign=spring", null, cookie),
    { source: "social", campaign: "spring", landingPage: "contact" },
  );
});

test("the checkout reads only validated tags, labels and hosts from the cookie", () => {
  assert.equal(storedCampaign(undefined), undefined);
  assert.equal(storedCampaign("{not json"), undefined);
  assert.equal(
    storedCampaign(JSON.stringify({ landingPage: "home" })),
    undefined,
  );
  assert.deepEqual(
    storedCampaign(
      JSON.stringify({
        source: "newsletter",
        term: "x\u0000y",
        landingPage: "/checkout?utm_source=x",
        referralDomain: "https://synthetic.example/path",
        lookupToken: "private",
      }),
    ),
    { source: "newsletter" },
  );
});
