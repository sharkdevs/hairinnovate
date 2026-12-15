import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { JSONReport } from "@playwright/test/reporter";
import {
  browserEvidenceProblems,
  checkBrowserEvidence,
} from "../../scripts/browser-evidence";

const projects = ["chromium", "mobile"];
const titles = ["first journey", "second journey"];
const discovery = () => ({
  config: {
    projects: projects.map((name) => ({ name, repeatEach: 1, retries: 0 })),
  },
  suites: [
    {
      title: "a.spec.ts",
      specs: titles.map((title) => ({
        title,
        tests: projects.map((projectName) => ({
          projectName,
          expectedStatus: "passed",
        })),
      })),
    },
  ],
  errors: [] as { message: string }[],
});
const summary = () => ({
  status: "passed",
  tests: projects.flatMap((project) =>
    titles.map((title) => ({
      title,
      project,
      status: "passed",
      durationMs: 1200,
    })),
  ),
});
type Discovery = ReturnType<typeof discovery>;
type Summary = ReturnType<typeof summary>;
const problems = (report: Discovery, result: unknown) =>
  browserEvidenceProblems(report as unknown as JSONReport, result).problems;

test("same-titled specs in different files cannot supply each other's missing project", () => {
  const report = discovery();
  const first = report.suites[0].specs[0];
  report.suites.push({
    title: "private-path.spec.ts",
    specs: [{ title: first.title, tests: first.tests.splice(1) }],
  });
  const found = problems(report, summary());
  assert.ok(found.includes("Ambiguous discovered journey: first journey"));
  for (const project of projects)
    assert.ok(
      found.includes(`Journey not discovered on ${project}: first journey`),
    );
  assert.ok(found.every((problem) => !problem.includes(".spec.ts")));
});

test("complete synthetic evidence passes and each gap is rejected", () => {
  assert.deepEqual(problems(discovery(), summary()), []);
  const cases: [string, (r: Discovery, s: Summary) => unknown][] = [
    [
      "Missing outcome on chromium: second journey",
      (_, s) => (s.tests = s.tests.filter((t) => t.title === "first journey")),
    ],
    [
      "Duplicate outcome on mobile: first journey",
      (_, s) => s.tests.push({ ...s.tests[2] }),
    ],
    [
      "Journey skipped on chromium: first journey",
      (_, s) => (s.tests[0].status = "skipped"),
    ],
    [
      "no positive measured duration on chromium: second journey",
      (_, s) => (s.tests[1].durationMs = 0),
    ],
    [
      "Outcome for unknown project firefox.",
      (_, s) => s.tests.push({ ...s.tests[0], project: "firefox" }),
    ],
    [
      "Outcome for an undiscovered journey on mobile: third journey",
      (_, s) => s.tests.push({ ...s.tests[3], title: "third journey" }),
    ],
    ["Browser run status is failed.", (_, s) => (s.status = "failed")],
    [
      "may contain only title, project, status and durationMs",
      (_, s) => Object.assign(s.tests[0], { trace: "trace.zip" }),
    ],
    [
      "Discovery: Error: item focused with '.only'",
      (r) =>
        r.errors.push({
          message:
            "Error: item focused with '.only' is not allowed due to the '--forbid-only' CLI flag\n    at spec",
        }),
    ],
    [
      "Journey not discovered on mobile: second journey",
      (r) => r.suites[0].specs[1].tests.pop(),
    ],
    ["No journeys discovered on chromium.", (r) => (r.suites = [])],
    [
      "Discovered journey is marked skipped on chromium: first journey",
      (r) => (r.suites[0].specs[0].tests[0].expectedStatus = "skipped"),
    ],
    [
      "Duplicate discovered journey on chromium: first journey",
      (r) => {
        const { tests } = r.suites[0].specs[0];
        tests.push({ ...tests[0] });
      },
    ],
    [
      "Journey not discovered on mobile: empty journey",
      (r) => r.suites[0].specs.push({ title: "empty journey", tests: [] }),
    ],
    [
      "Unknown browser project firefox.",
      (r) =>
        r.config.projects.push({ name: "firefox", repeatEach: 1, retries: 0 }),
    ],
    [
      "mobile must run each journey once, without retries.",
      (r) => (r.config.projects[1].retries = 1),
    ],
  ];
  for (const [expected, mutate] of cases) {
    const report = discovery(),
      result = summary();
    mutate(report, result);
    const found = problems(report, result);
    assert.ok(
      found.some((p) => p.includes(expected)),
      `${expected}\n${found.join("\n")}`,
    );
  }
  assert.deepEqual(problems(discovery(), null), [
    "Browser summary must contain only a status and an outcome list.",
  ]);
});

test("real Playwright discovery accepts a full synthetic run and rejects a focused one", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "browser-evidence-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const playwright = JSON.stringify(require.resolve("@playwright/test"));
  const reporter = JSON.stringify(
    resolve(__dirname, "../../scripts/browser-summary.ts"),
  );
  writeFileSync(
    join(dir, "playwright.config.cjs"),
    `module.exports = { testDir: ".", workers: 1, retries: 0, reporter: [[${reporter}]], projects: [{ name: "chromium" }, { name: "mobile" }] };`,
  );
  const journey = (title: string, method = "test") =>
    `${method}(${JSON.stringify(title)}, () => new Promise((done) => setTimeout(done, 5)));`;
  const spec = (file: string, body: string[]) =>
    writeFileSync(
      join(dir, file),
      [`const { test } = require(${playwright});`, ...body].join("\n"),
    );
  const run = () =>
    spawnSync(
      process.execPath,
      [require.resolve("@playwright/test/cli"), "test"],
      {
        cwd: dir,
        encoding: "utf8",
      },
    ).status;

  spec("a.spec.cjs", [
    journey("first journey"),
    `test.describe("group", () => { ${journey("nested journey")} });`,
  ]);
  assert.equal(run(), 0);
  assert.deepEqual(checkBrowserEvidence(dir), { problems: [], journeys: 2 });

  spec("b.spec.cjs", [journey("focused journey", "test.only")]);
  assert.equal(run(), 0);
  const focused = checkBrowserEvidence(dir).problems;
  for (const expected of [
    "Discovery: Error: item focused with '.only'",
    "No journeys discovered on mobile.",
    "Playwright discovery exited unsuccessfully.",
  ])
    assert.ok(
      focused.some((p) => p.startsWith(expected)),
      `${expected}\n${focused.join("\n")}`,
    );
});
