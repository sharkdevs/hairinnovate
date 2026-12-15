import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  pageSummary,
  queueHref,
  queueQuery,
  readQueue,
} from "../../apps/erp/lib/queue";
import { cents, parseQuote } from "../../apps/erp/lib/quote-lines";

const keys = { q: "jq", status: "js", offset: "jo" };
const allowed = ["OPEN", "ALL", "COMPLETED"];

test("queue state ignores malformed bookmarks and never exceeds the API bounds", () => {
  assert.deepEqual(readQueue({}, keys, "OPEN", allowed), {
    q: "",
    status: "OPEN",
    offset: 0,
  });
  assert.deepEqual(
    readQueue(
      { jq: ["  wig  ", "ignored"], js: "BOGUS", jo: "-5" },
      keys,
      "OPEN",
      allowed,
    ),
    { q: "wig", status: "OPEN", offset: 0 },
  );
  assert.equal(
    readQueue({ jo: "999999999" }, keys, "OPEN", allowed).offset,
    100000,
  );
  assert.equal(readQueue({ jo: "abc" }, keys, "OPEN", allowed).offset, 0);
  assert.equal(
    readQueue({ jq: "x".repeat(200) }, keys, "OPEN", allowed).q.length,
    80,
  );
  assert.equal(readQueue({ js: "ALL" }, keys, "OPEN", allowed).status, "ALL");
});

test("queue links keep the other queue's state and drop the first offset", () => {
  assert.equal(
    queueQuery({ q: "Ann & Bo", status: "OPEN", offset: 20 }),
    "limit=20&offset=20&q=Ann+%26+Bo&status=OPEN",
  );
  assert.equal(
    queueQuery({ q: "", status: "ALL", offset: 0 }),
    "limit=20&offset=0",
  );
  const params = { rq: "REQ 1", ro: "40", jo: "20", js: ["COMPLETED"] };
  assert.equal(
    queueHref("/services", params, { jo: "40" }),
    "/services?rq=REQ+1&ro=40&jo=40&js=COMPLETED",
  );
  assert.equal(
    queueHref("/services", params, { jo: undefined, js: undefined }),
    "/services?rq=REQ+1&ro=40",
  );
  assert.equal(queueHref("/work", {}, { offset: undefined }), "/work");
  const page = {
    items: [1, 2, 3],
    total: 43,
    offset: 40,
    limit: 20,
    hasMore: false,
  };
  assert.equal(pageSummary(page), "Showing 41–43 of 43");
  assert.equal(pageSummary({ ...page, items: [] }), null);
});

test("quote lines are itemised, bounded and exact to the cent", () => {
  assert.equal(cents("60.20"), 6020n);
  assert.equal(cents("15.5"), 1550n);
  assert.equal(cents("0"), 0n);
  for (const bad of ["", "1.234", "-1", "1e3", "01", "1,000", "1."])
    assert.equal(cents(bad), null);

  const ok = parseQuote(
    [
      { description: " Labour ", quantity: "2", price: "60.20" },
      { description: "Trim", quantity: "1", price: "15.05" },
      { description: "", quantity: "1", price: "" },
    ],
    "20.00",
  );
  assert.ok(!("error" in ok));
  assert.equal(ok.total, 13545n);
  assert.deepEqual(ok.lines, [
    { description: "Labour", quantity: 2, unitPrice: "60.20" },
    { description: "Trim", quantity: 1, unitPrice: "15.05" },
  ]);

  const failure = (
    rows: Parameters<typeof parseQuote>[0],
    deposit = "0.00",
  ) => {
    const result = parseQuote(rows, deposit);
    assert.ok("error" in result, "expected a validation error");
    return result.error;
  };
  const line = { description: "Labour", quantity: "1", price: "10.00" };
  assert.match(failure([{ ...line, price: "" }]), /line 1/);
  assert.match(failure([line, { ...line, price: "" }]), /line 2/);
  assert.match(failure([{ ...line, quantity: "0" }]), /Quantity for line 1/);
  assert.match(failure([{ ...line, quantity: "10001" }]), /Quantity/);
  assert.match(failure([{ ...line, price: "1.234" }]), /amount/);
  assert.match(failure([line], "10.01"), /deposit/);
  assert.match(failure([line], "abc"), /deposit/);
  assert.match(
    failure([{ description: "", quantity: "1", price: "" }]),
    /line 1/,
  );
  assert.match(failure(Array.from({ length: 51 }, () => line)), /at most 50/);
  assert.ok(
    !(
      "error" in
      parseQuote(
        Array.from({ length: 50 }, () => line),
        "10.00",
      )
    ),
  );
  assert.match(
    failure([
      { description: "Huge", quantity: "10000", price: "999999999999" },
    ]),
    /too large/,
  );
});
