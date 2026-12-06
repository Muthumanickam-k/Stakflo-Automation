import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import * as crypto from "node:crypto";

/**
 * Files final test failures as Plane issues (https://developers.plane.so).
 *
 * Opt-in: nothing is sent unless PLANE_ENABLED=true. With PLANE_DRY_RUN=true it only logs what it would do.
 * Dedupe: each test gets a stable external_id; if the issue already exists (HTTP 409) a comment is added
 * to it instead of creating a duplicate.
 */
const SOURCE = "stakflo-automation";

const cfg = () => ({
  enabled: /^(1|true|yes|on)$/i.test(process.env.PLANE_ENABLED ?? ""),
  dryRun: /^(1|true|yes|on)$/i.test(process.env.PLANE_DRY_RUN ?? ""),
  base: (process.env.PLANE_API_URL || "https://api.plane.so").replace(/\/+$/, ""),
  key: process.env.PLANE_API_KEY ?? "",
  workspace: process.env.PLANE_WORKSPACE_SLUG ?? "",
  project: process.env.PLANE_PROJECT_ID ?? "",
  stateId: process.env.PLANE_STATE_ID ?? "",
  labelIds: (process.env.PLANE_LABEL_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
});

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

interface Failure { test: TestCase; result: TestResult }

export default class PlaneReporter implements Reporter {
  private failures = new Map<string, Failure>();

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === "passed" || result.status === "skipped") {
      if (result.status === "passed") this.failures.delete(test.id);
      return;
    }
    if (result.status === "interrupted") return;
    this.failures.set(test.id, { test, result }); // last attempt wins
  }

  async onEnd(_result: FullResult): Promise<void> {
    const c = cfg();
    if (!c.enabled || this.failures.size === 0) return;
    if (!c.dryRun && (!c.key || !c.workspace || !c.project)) {
      console.warn("[plane] PLANE_API_KEY / PLANE_WORKSPACE_SLUG / PLANE_PROJECT_ID missing - skipping.");
      return;
    }
    for (const { test, result } of this.failures.values()) {
      try {
        await this.report(c, test, result);
      } catch (e) {
        console.warn(`[plane] could not report "${test.title}": ${(e as Error).message}`);
      }
    }
  }

  private async report(c: ReturnType<typeof cfg>, test: TestCase, result: TestResult) {
    const titlePath = test.titlePath().filter(Boolean).slice(1); // drop project name
    const externalId = crypto.createHash("sha1").update(titlePath.join(" > ")).digest("hex").slice(0, 32);
    const err = stripAnsi(result.error?.message ?? "No error message").slice(0, 3000);
    const envName = process.env.TEST_ENV || "qa";
    const body =
      `<p><b>Test:</b> ${esc(titlePath.join(" › "))}</p>` +
      `<p><b>Project:</b> ${esc(test.parent.project()?.name ?? "")} | <b>Env:</b> ${esc(envName)} | ` +
      `<b>Status:</b> ${result.status} | <b>Retry:</b> ${result.retry}</p>` +
      `<p><b>File:</b> ${esc(test.location.file.split(/[\/]tests[\/]/).pop() ?? "")}:${test.location.line}</p>` +
      `<pre>${esc(err)}</pre>`;
    const name = `[Auto] ${titlePath.join(" › ")}`.slice(0, 250);

    if (c.dryRun) {
      console.log(`[plane][dry-run] would file: ${name} (external_id=${externalId})`);
      return;
    }

    const api = `${c.base}/api/v1/workspaces/${c.workspace}/projects/${c.project}/issues/`;
    const headers = { "X-API-Key": c.key, "Content-Type": "application/json" };
    const payload: Record<string, unknown> = {
      name,
      description_html: body,
      priority: "high",
      external_source: SOURCE,
      external_id: externalId,
    };
    if (c.stateId) payload.state = c.stateId;
    if (c.labelIds.length) payload.labels = c.labelIds;

    const res = await fetch(api, { method: "POST", headers, body: JSON.stringify(payload) });
    if (res.status === 409) {
      const existing = (await res.json()) as { id?: string };
      if (existing.id) {
        await fetch(`${api}${existing.id}/comments/`, {
          method: "POST",
          headers,
          body: JSON.stringify({ comment_html: `<p>Failed again (${esc(envName)}, ${new Date().toISOString()}).</p><pre>${esc(err)}</pre>` }),
        });
        console.log(`[plane] commented on existing issue for "${test.title}"`);
      }
      return;
    }
    if (!res.ok) throw new Error(`Plane responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    console.log(`[plane] created issue for "${test.title}"`);
  }
}
