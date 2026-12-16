import { mkdirSync, writeFileSync } from "node:fs";
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

/** Describe and test titles only; scripts/browser-evidence.ts uses the same journey identity. */
function journeyTitle(test: TestCase) {
  const titles = [test.title];
  for (
    let suite = test.parent;
    suite.type === "describe";
    suite = suite.parent!
  )
    titles.unshift(suite.title);
  return titles.join(" › ");
}

/** CI can publish outcomes, not traces, callback arguments or signed-in screenshots. */
export default class BrowserSummary implements Reporter {
  private readonly tests: {
    title: string;
    project: string;
    status: string;
    durationMs: number;
  }[] = [];

  onTestEnd(test: TestCase, result: TestResult) {
    this.tests.push({
      title: journeyTitle(test),
      project: test.parent.project()?.name ?? "",
      status: result.status,
      durationMs: result.duration,
    });
  }

  onEnd(result: FullResult) {
    mkdirSync("test-results", { recursive: true });
    writeFileSync(
      "test-results/summary.json",
      JSON.stringify({ status: result.status, tests: this.tests }, null, 2),
    );
  }
}
