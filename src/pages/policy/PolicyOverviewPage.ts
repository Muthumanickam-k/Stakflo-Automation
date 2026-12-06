import { expect, type Locator, type Page } from "@playwright/test";

export type StatCard = "Policies" | "Published" | "In Review" | "Draft" | "Expired" | "Archived";
export const STAT_CARDS: { label: StatCard; key: string; summary: string }[] = [
  { label: "Policies", key: "total", summary: "total" },
  { label: "Published", key: "published", summary: "published" },
  { label: "In Review", key: "in_review", summary: "in_review" },
  { label: "Draft", key: "draft", summary: "draft" },
  { label: "Expired", key: "expired", summary: "expired" },
  { label: "Archived", key: "archived", summary: "archived" },
];

/** /policies/overview: six status cards (links to the filtered list) and the chart cards. */
export class PolicyOverviewPage {
  readonly tabs: Locator;
  constructor(readonly page: Page) {
    this.tabs = page.getByRole("tablist");
  }

  async open(): Promise<this> {
    await this.page.goto("/policies/overview");
    await expect(this.page.getByText("Loading policy overview")).toBeHidden({ timeout: 30_000 });
    await expect(this.card("Policies")).toBeVisible({ timeout: 30_000 });
    return this;
  }

  /** A status card is one link: aria-label "<Label>: <n>. View in All Policies". */
  card(label: StatCard): Locator {
    return this.page.getByRole("link", { name: new RegExp(`^${label}: \\d+\\. View in All Policies`) });
  }

  /** The number on a status card, read from its accessible name. */
  async count(label: StatCard): Promise<number> {
    const name = (await this.card(label).getAttribute("aria-label")) ?? "";
    return Number(/: (\d+)\./.exec(name)?.[1] ?? NaN);
  }

  /** A chart card (Policy Status, Approval Workflow, Acceptance Rate, Framework Coverage, ...) by its title. */
  chart(title: string): Locator {
    return this.page.locator('[data-slot="card"]').filter({ has: this.page.locator('[data-slot="card-title"]', { hasText: title }) });
  }

  tab(name: string): Locator {
    return this.tabs.getByRole("tab", { name, exact: true });
  }
}

/** The status counts in the policy-dashboard response, wherever the API wraps them. */
export function dashboardSummary(data: unknown): Record<string, number> {
  const d: any = data ?? {};
  const summary = d.summary ?? d.data?.summary ?? {};
  return Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, Number(v) || 0]));
}
