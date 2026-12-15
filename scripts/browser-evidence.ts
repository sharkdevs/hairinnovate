import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";

/** Each discovered journey must pass exactly once with a measured duration on every project. */
export const browserProjects = ["chromium", "mobile"];
const outcomeFields = "durationMs,project,status,title";

function fields(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.keys(value).sort().join()
    : undefined;
}

export function browserEvidenceProblems(report: JSONReport, summary: unknown) {
  const problems = new Set<string>();
  for (const error of report.errors)
    problems.add(`Discovery: ${error.message?.split("\n")[0] ?? "error"}`);
  for (const project of report.config.projects)
    if (!browserProjects.includes(project.name))
      problems.add(`Unknown browser project ${project.name}.`);
    else if (project.repeatEach !== 1 || project.retries !== 0)
      problems.add(
        `${project.name} must run each journey once, without retries.`,
      );

  const journeys = new Set<string>();
  const walk = (suite: JSONReportSuite, chain: string[]) => {
    for (const spec of suite.specs) {
      // Playwright groups tests by source location. Check that group before
      // reducing it to the path-free title used by the published summary.
      const title = [...chain, spec.title].join(" › ");
      if (journeys.has(title))
        problems.add(`Ambiguous discovered journey: ${title}`);
      journeys.add(title);
      const projects = new Set<string>();
      for (const test of spec.tests) {
        if (!browserProjects.includes(test.projectName))
          problems.add(`Unknown browser project ${test.projectName}.`);
        else if (projects.has(test.projectName))
          problems.add(
            `Duplicate discovered journey on ${test.projectName}: ${title}`,
          );
        else projects.add(test.projectName);
        if (test.expectedStatus !== "passed")
          problems.add(
            `Discovered journey is marked ${test.expectedStatus} on ${test.projectName}: ${title}`,
          );
      }
      for (const project of browserProjects)
        if (!projects.has(project))
          problems.add(`Journey not discovered on ${project}: ${title}`);
    }
    for (const child of suite.suites ?? [])
      walk(child, [...chain, child.title]);
  };
  for (const file of report.suites) walk(file, []);
  if (!journeys.size)
    for (const project of browserProjects)
      problems.add(`No journeys discovered on ${project}.`);

  const tests = (summary as { tests?: unknown } | null)?.tests;
  const status = (summary as { status?: unknown } | null)?.status;
  if (
    fields(summary) !== "status,tests" ||
    !Array.isArray(tests) ||
    typeof status !== "string"
  ) {
    problems.add(
      "Browser summary must contain only a status and an outcome list.",
    );
    return { problems: [...problems], journeys: journeys.size };
  }
  if (status !== "passed") problems.add(`Browser run status is ${status}.`);
  const seen = new Map(browserProjects.map((p) => [p, new Set<string>()]));
  for (const outcome of tests) {
    if (
      fields(outcome) !== outcomeFields ||
      typeof outcome.title !== "string" ||
      typeof outcome.project !== "string" ||
      typeof outcome.status !== "string"
    ) {
      problems.add(
        "Browser outcomes may contain only title, project, status and durationMs.",
      );
      continue;
    }
    const label = `${outcome.project}: ${outcome.title}`;
    const titles = seen.get(outcome.project);
    if (!titles) {
      problems.add(`Outcome for unknown project ${outcome.project}.`);
      continue;
    }
    if (titles.has(outcome.title))
      problems.add(`Duplicate outcome on ${label}`);
    titles.add(outcome.title);
    if (!journeys.has(outcome.title))
      problems.add(`Outcome for an undiscovered journey on ${label}`);
    if (outcome.status !== "passed")
      problems.add(`Journey ${outcome.status} on ${label}`);
    if (
      typeof outcome.durationMs !== "number" ||
      !Number.isFinite(outcome.durationMs) ||
      outcome.durationMs <= 0
    )
      problems.add(`Journey has no positive measured duration on ${label}`);
  }
  for (const [project, titles] of seen)
    for (const title of journeys)
      if (!titles.has(title))
        problems.add(`Missing outcome on ${project}: ${title}`);
  return { problems: [...problems], journeys: journeys.size };
}

/** Lists the unfiltered suite in memory; the JSON's paths and config are never written. */
export function checkBrowserEvidence(cwd: string, filters: string[] = []) {
  const env = { ...process.env };
  for (const name of ["DIR", "NAME", "FILE"])
    delete env[`PLAYWRIGHT_JSON_OUTPUT_${name}`];
  const listed = spawnSync(
    process.execPath,
    [
      require.resolve("@playwright/test/cli"),
      "test",
      "--list",
      "--forbid-only",
      "--reporter=json",
      ...filters,
    ],
    { cwd, env, encoding: "utf8", maxBuffer: 64 << 20 },
  );
  let report: JSONReport;
  try {
    report = JSON.parse(listed.stdout);
  } catch {
    return {
      problems: ["Playwright discovery did not return a JSON report."],
      journeys: 0,
    };
  }
  let summary: unknown = null;
  try {
    summary = JSON.parse(
      readFileSync(join(cwd, "test-results", "summary.json"), "utf8"),
    );
  } catch {
    // A missing or unreadable summary is reported as invalid below.
  }
  const result = browserEvidenceProblems(report, summary);
  if (listed.status !== 0)
    result.problems.push("Playwright discovery exited unsuccessfully.");
  return result;
}

if (require.main === module) {
  const { problems, journeys } = checkBrowserEvidence(
    process.cwd(),
    process.argv.slice(2),
  );
  if (problems.length) {
    console.error(
      `Browser evidence rejected with ${problems.length} problem(s):`,
    );
    for (const problem of problems.slice(0, 50)) console.error(`- ${problem}`);
    if (problems.length > 50) console.error(`- ${problems.length - 50} more`);
    process.exitCode = 1;
  } else
    console.log(
      `Browser evidence accepted: ${journeys} discovered journeys passed once on ${browserProjects.join(" and ")}.`,
    );
}
