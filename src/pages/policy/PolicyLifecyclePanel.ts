import { expect, type Locator, type Page } from "@playwright/test";

export interface LifecycleStep {
  title: string;
  detail: string;
  /** The date shown on the right: a date, "In progress" or "Pending". */
  date: string;
}

export interface SummaryRow {
  name: string;
  status: string;
  date: string;
  reason: string;
}

/** The Overview tab of a policy's details page: the Policy Lifecycle card and the Approval Summary card of the version shown. */
export class PolicyLifecyclePanel {
  constructor(readonly page: Page) {}

  private get lifecycle(): Locator {
    return this.page.locator("section").filter({ has: this.page.getByText("Policy Lifecycle", { exact: true }) }).first();
  }

  private get summary(): Locator {
    return this.page.locator("section").filter({ has: this.page.getByText("Approval Summary", { exact: true }) }).first();
  }

  async waitUntilShown(): Promise<this> {
    await expect(this.lifecycle).toBeVisible({ timeout: 30_000 });
    await expect(this.summary).toBeVisible();
    return this;
  }

  /** "2 of 4 complete" -> [2, 4]. */
  async complete(): Promise<[number, number]> {
    const text = (await this.lifecycle.innerText()).replace(/\s+/g, " ");
    const m = /(\d+) of (\d+) complete/.exec(text);
    if (!m) throw new Error(`No "n of m complete" in the lifecycle card: ${text.slice(0, 120)}`);
    return [Number(m[1]), Number(m[2])];
  }

  /** The steps in order: Created, Draft or In Review, Approved or Rejected, Published. */
  async steps(): Promise<LifecycleStep[]> {
    const items = this.lifecycle.locator("ol > li");
    const out: LifecycleStep[] = [];
    for (const item of await items.all()) {
      const texts = (await item.locator("p").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
      out.push({ title: texts[0] ?? "", detail: texts[1] ?? "", date: texts[2] ?? "" });
    }
    return out;
  }

  async step(title: string): Promise<LifecycleStep | undefined> {
    return (await this.steps()).find((s) => s.title === title);
  }

  /** The count in the Approval Summary header: "1/1 approved" or "1 rejected". */
  async summaryCount(): Promise<string> {
    const text = (await this.summary.innerText()).replace(/\s+/g, " ");
    return /(\d+\/\d+ approved|\d+ rejected)/.exec(text)?.[1] ?? "";
  }

  async noApprovers(): Promise<boolean> {
    return this.summary.getByText("No approvers on this version.").isVisible();
  }

  async rows(): Promise<SummaryRow[]> {
    const out: SummaryRow[] = [];
    for (const row of await this.summary.locator("tbody tr").all()) {
      const cells = (await row.locator("td").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
      out.push({ name: cells[0] ?? "", status: cells[1] ?? "", date: cells[2] ?? "", reason: cells[3] ?? "" });
    }
    return out;
  }
}

/** "2026-12-06T..." -> "06-12-2026", the format the details page shows; "N/A" when there is no date. */
export const shownDate = (value?: string | null): string => {
  const day = value ? String(value).slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day.split("-").reverse().join("-") : "N/A";
};

const parts = (day: string) => day.slice(0, 10).split("-").map(Number) as [number, number, number];

/** One year later, clamped to the end of the month (a 29 February becomes 28 February). */
export function plusOneYear(day: string): string {
  const [y, m, d] = parts(day);
  let t = new Date(Date.UTC(y + 1, m - 1, d));
  if (t.getUTCDate() !== d) t = new Date(Date.UTC(y + 1, m, 0));
  return t.toISOString().slice(0, 10);
}

/** One month earlier, clamped to the end of that month. */
export function minusOneMonth(day: string): string {
  const [y, m, d] = parts(day);
  let t = new Date(Date.UTC(y, m - 2, d));
  if (t.getUTCDate() !== d) t = new Date(Date.UTC(y, m - 1, 0));
  return t.toISOString().slice(0, 10);
}

export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000);
