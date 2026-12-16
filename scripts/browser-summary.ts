import { mkdirSync, writeFileSync } from "node:fs";
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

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
      title: test.title,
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
