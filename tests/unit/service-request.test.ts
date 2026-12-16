import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  isRequestKey,
  readServiceRequest,
  serviceFieldOrder,
} from "../../apps/storefront/lib/service-request";
import {
  findNeed,
  serviceForNeed,
} from "../../apps/storefront/lib/service-needs";

const offered = {
  items: [
    { id: "svc-repair", kind: "SERVICE" },
    { id: "svc-custom", kind: "CUSTOM_WIG" },
  ],
  branches: [{ id: "branch-nbo" }],
};
const form = (fields: Record<string, string>) => (key: string) =>
  fields[key] ?? null;
const entered = {
  type: "svc-custom",
  branch: "branch-nbo",
  description: "  Synthetic custom unit for an event  ",
  name: " Synthetic requester ",
  phone: "0712 345 678",
};

test("a valid custom request sends trimmed fields, a canonical phone and only the entered preferences", () => {
  const { errors, body } = readServiceRequest(
    form({ ...entered, style: " Body wave ", length: "18 in", lace: "  " }),
    offered,
  );
  assert.deepEqual(errors, {});
  assert.deepEqual(body, {
    name: "Synthetic requester",
    phone: "+254712345678",
    serviceTypeId: "svc-custom",
    branchId: "branch-nbo",
    description: "Synthetic custom unit for an event",
    specification: { style: "Body wave", length: "18 in" },
  });
  const plain = readServiceRequest(
    form({ ...entered, type: "svc-repair" }),
    offered,
  );
  assert.equal(plain.body && "specification" in plain.body, false);
});

test("an invalid phone and a custom request without preferences are both reported, and every entry is kept", () => {
  const fields = {
    ...entered,
    phone: "12345",
    color: "   ",
  };
  const { values, errors, body } = readServiceRequest(form(fields), offered);
  assert.equal(body, undefined);
  assert.deepEqual(Object.keys(errors), ["preferences", "phone"]);
  assert.match(errors.phone!, /valid Kenyan mobile number/);
  assert.match(errors.preferences!, /at least one preference/);
  for (const [key, value] of Object.entries(fields))
    assert.equal(values[key as keyof typeof values], value, key);
  assert.equal(values.style, "");
});

test("required, retired and oversized fields get their own message instead of being dropped", () => {
  const empty = readServiceRequest(form({}), offered);
  assert.deepEqual(Object.keys(empty.errors), [
    "type",
    "branch",
    "description",
    "name",
    "phone",
  ]);
  const stale = readServiceRequest(
    form({
      ...entered,
      type: "svc-retired",
      branch: "branch-closed",
      texture: "x".repeat(81),
      style: "y".repeat(120),
    }),
    offered,
  );
  assert.deepEqual(Object.keys(stale.errors), ["type", "branch", "texture"]);
  assert.equal(stale.values.texture, "x".repeat(81));
  assert.equal(stale.body, undefined);
  // Error links follow the visible field order.
  assert.deepEqual(
    serviceFieldOrder.filter((k) => k in stale.errors),
    ["type", "branch", "texture"],
  );
});

test("only a UUID request key is sent as the idempotency key", () => {
  assert.ok(isRequestKey("3f2b8a52-6c1d-4e8f-9a0b-1c2d3e4f5a6b"));
  for (const key of [null, "", "not-a-key", "3f2b8a52-6c1d-4e8f-9a0b"])
    assert.equal(isRequestKey(key), false);
});

test("a need only opens a service the API offers, preferring the closest match", () => {
  const fixtures = [
    { id: "svc-assess", name: "Demo service assessment", kind: "SERVICE" },
    { id: "svc-fit", name: "Synthetic wig fitting", kind: "SERVICE" },
    { id: "svc-any", name: "Synthetic custom", kind: "CUSTOM" },
    { id: "svc-wig", name: "Synthetic custom wig", kind: "CUSTOM_WIG" },
  ];
  const need = (id: string) => findNeed(id)!;
  assert.equal(serviceForNeed(need("fit"), fixtures)?.id, "svc-fit");
  assert.equal(serviceForNeed(need("refresh"), fixtures)?.id, "svc-assess");
  assert.equal(serviceForNeed(need("custom"), fixtures)?.id, "svc-wig");
  assert.equal(
    serviceForNeed(
      need("custom"),
      fixtures.filter((o) => o.kind !== "CUSTOM_WIG"),
    )?.id,
    "svc-any",
  );
  const customOnly = fixtures.filter((o) => o.kind.startsWith("CUSTOM"));
  assert.equal(serviceForNeed(need("fit"), customOnly), undefined);
  assert.equal(serviceForNeed(need("custom"), fixtures.slice(0, 2)), undefined);
  assert.equal(serviceForNeed(need("refresh"), []), undefined);
  assert.equal(findNeed("unknown"), undefined);
  assert.equal(findNeed(["fit"]), undefined);
});

test("a need never borrows a service named for another need or an unrelated first row", () => {
  const need = (id: string) => findNeed(id)!;
  const fittingOnly = [
    { id: "svc-braid", name: "Synthetic braid takedown", kind: "SERVICE" },
    { id: "svc-fit", name: "Synthetic wig fitting", kind: "SERVICE" },
  ];
  assert.equal(serviceForNeed(need("fit"), fittingOnly)?.id, "svc-fit");
  assert.equal(serviceForNeed(need("refresh"), fittingOnly), undefined);
  const refreshOnly = [
    { id: "svc-wash", name: "Synthetic wash and restyle", kind: "SERVICE" },
  ];
  assert.equal(serviceForNeed(need("fit"), refreshOnly), undefined);
  assert.equal(serviceForNeed(need("refresh"), refreshOnly)?.id, "svc-wash");
  // A fitting assessment is named for fitting, so it is not the general assessment for a refresh.
  const fittingAssessment = [
    { id: "svc-fa", name: "Synthetic fitting assessment", kind: "SERVICE" },
  ];
  assert.equal(serviceForNeed(need("fit"), fittingAssessment)?.id, "svc-fa");
  assert.equal(serviceForNeed(need("refresh"), fittingAssessment), undefined);
});
