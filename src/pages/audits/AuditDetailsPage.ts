import { expect, type Locator, type Page } from "@playwright/test";

/**
 * /audits/active-audits/<framework slug>?audit_id=<id>: overview cards, the requirement list on the left and the
 * selected requirement on the right (findings, evidence). The admin and the auditor portal share this page.
 */
export class AuditDetailsPage {
  readonly criteriaSearch: Locator;
  constructor(readonly page: Page) {
    this.criteriaSearch = page.getByPlaceholder("Search by criteria");
  }

  async open(slug: string, auditId: string): Promise<this> {
    await this.page.goto(`/audits/active-audits/${encodeURIComponent(slug)}?audit_id=${auditId}`);
    // The stat cards sit behind a "Show stats" / "Hide stats" toggle in the header (collapsed by default).
    await expect(this.page.getByText("Overall Progress")).toBeVisible({ timeout: 45_000 });
    const stats = this.page.getByText("Total Requirements", { exact: true });
    const show = this.page.getByRole("button", { name: "Show stats" });
    // Either the cards are already open or their toggle is there (it may take a moment to draw).
    await expect(stats.or(show)).toBeVisible({ timeout: 30_000 });
    if (await show.isVisible()) await show.click();
    await expect(stats).toBeVisible({ timeout: 30_000 });
    return this;
  }

  /** The number on an overview card, e.g. "Total Requirements", "Evidence", "Finding", "Observation". */
  async cardValue(label: string): Promise<number> {
    const text = (await this.page.getByText(label, { exact: true }).first().locator("xpath=..").innerText()).replace(label, "");
    return Number(/\d+/.exec(text)?.[0] ?? NaN);
  }

  /** A card shows 0 until its numbers have loaded, so wait for the expected value instead of reading it once (soft). */
  async expectCard(label: string, expected: number, message = `card "${label}"`): Promise<void> {
    await expect.soft.poll(() => this.cardValue(label), { message, timeout: 20_000, intervals: [500, 1_000, 2_000] }).toBe(expected);
  }

  /** The requirement list: it is the aside that holds the "Search by criteria" box. */
  private get aside(): Locator {
    return this.page.locator("aside").filter({ has: this.criteriaSearch });
  }

  /** Opens the first requirement group and selects its first requirement. Returns the requirement's text. */
  async selectFirstRequirement(): Promise<string> {
    const group = this.aside.locator("div.mb-1").filter({ has: this.page.locator("button svg.lucide-chevron-right, button svg.lucide-chevron-down") }).first();
    const requirement = group.getByRole("button").filter({ hasText: /Not Started|In Progress|Review Completed/ }).first();
    // The first group is usually open already (clicking its header would close it): open it only when its rows are hidden.
    await expect(group).toBeVisible({ timeout: 30_000 });
    await this.page.waitForTimeout(500);
    if ((await requirement.count()) === 0) await group.locator("button").first().click();
    await expect(requirement).toBeVisible({ timeout: 30_000 });
    const text = (await requirement.innerText()).replace(/\s+/g, " ").trim();
    await requirement.click();
    return text;
  }

  /** Create Finding: type finding, title, description, nature, priority, effort, due date, Submit. */
  async createFinding(input: { title: string; description: string; nature: string; priority: "P1" | "P2" | "P3"; effort: "High" | "Medium" | "Low" }): Promise<void> {
    // The button is on the requirement panel's Findings tab.
    await this.page.getByRole("tab", { name: /^Findings/ }).click();
    await this.page.getByRole("button", { name: "Create Finding" }).first().click();
    const dialog = this.page.getByRole("dialog").filter({ hasText: "Create Finding" });
    await expect(dialog).toBeVisible();
    await dialog.locator('input[name="title"]').fill(input.title);
    await dialog.locator('textarea[name="description"]').fill(input.description);
    await dialog.locator('input[name="nature"]').fill(input.nature);
    await dialog.getByRole("combobox").filter({ hasText: "Select priority" }).click();
    await this.page.getByRole("option", { name: new RegExp(`^${input.priority}`) }).click();
    await dialog.getByRole("combobox").filter({ hasText: "Select effort" }).click();
    await this.page.getByRole("option", { name: input.effort, exact: true }).click();
    // Due date: open the picker and take the last selectable day (today or later).
    await dialog.locator("label", { hasText: "Due Date" }).locator("xpath=..").getByRole("button").first().click();
    await this.page.locator('[role="gridcell"] button:not([disabled])').last().click();
    await dialog.getByRole("button", { name: "Submit" }).click();
    await expect(this.page.getByText("Finding created successfully")).toBeVisible({ timeout: 30_000 });
  }
}

/** Helpers for the requirement list and panel, added for scope, evidence and status tests. */
export class AuditRequirementPanel {
  constructor(readonly page: Page) {}

  private get aside(): Locator {
    return this.page.locator("aside").filter({ has: this.page.getByPlaceholder("Search by criteria") });
  }

  /** One container per requirement group: the group header button (with a chevron icon) and its requirement rows. */
  private get groups(): Locator {
    return this.aside.locator("div.mb-1").filter({ has: this.page.locator("button svg.lucide-chevron-right, button svg.lucide-chevron-down") });
  }

  private groupButton(group: Locator): Locator {
    return group.locator("button").filter({ has: this.page.locator("svg.lucide-chevron-right, svg.lucide-chevron-down") }).first();
  }

  /** Titles of the requirement groups the signed-in user can see (admin: all of the audit's scope, auditor: only theirs). */
  async groupTitles(): Promise<string[]> {
    await expect(this.aside).toBeVisible({ timeout: 45_000 });
    await expect(this.groups.first()).toBeVisible({ timeout: 45_000 });
    const titles: string[] = [];
    for (const group of await this.groups.all()) {
      titles.push((await this.groupButton(group).locator("p.font-semibold").first().innerText()).replace(/\s+/g, " ").trim());
    }
    return titles;
  }

  /** Opens the requirement groups one by one and selects each requirement once, until `accept` returns true for the panel's API reply. */
  async selectRequirementWhere(auditId: string, accept: (detail: any) => boolean, maxTries = 80): Promise<{ detail: any; text: string; clauseId: string }> {
    await expect(this.groups.first()).toBeVisible({ timeout: 45_000 });
    const groupCount = await this.groups.count();
    let tries = 0;
    for (let g = 0; g < groupCount && tries < maxTries; g++) {
      const group = this.groups.nth(g);
      const rows = group.getByRole("button").filter({ hasText: /Not Started|In Progress|Review Completed/ });
      // A group's requirement rows are only in the page once it is open.
      if ((await rows.count()) === 0) await this.groupButton(group).click();
      await expect(rows.first()).toBeVisible({ timeout: 30_000 });
      const n = await rows.count();
      for (let r = 0; r < n && tries < maxTries; r++, tries++) {
        const loaded = this.page.waitForResponse((resp) => resp.url().includes(`/audits/${auditId}/requirements/`) && resp.request().method() === "GET", { timeout: 20_000 });
        const text = (await rows.nth(r).innerText()).replace(/\s+/g, " ").trim();
        await rows.nth(r).click();
        const response = await loaded;
        const detail = ((await response.json()) as any)?.data;
        const clauseId = /\/requirements\/([^/?]+)/.exec(response.url())?.[1] ?? "";
        if (detail && accept(detail)) return { detail, text, clauseId };
      }
    }
    throw new Error(`No requirement matched in ${tries} tries`);
  }
}
