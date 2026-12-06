import { expect, type Locator, type Page } from "@playwright/test";

/** /risk/register: list, search, filters, Add Scenario and the risk detail page. */
export class RiskRegisterPage {
  readonly search: Locator;
  readonly addScenario: Locator;
  readonly lifecycleFilter: Locator;
  readonly dialog: Locator;

  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by scenario");
    this.addScenario = page.getByRole("button", { name: "Add Scenario" });
    this.lifecycleFilter = page.getByRole("combobox", { name: "Lifecycle filter" });
    this.dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add Scenario" }) });
  }

  async open(): Promise<this> {
    await this.page.goto("/risk/register");
    await expect(this.search).toBeVisible({ timeout: 30_000 });
    // The app remembers the lifecycle filter in the session; start every test from "All lifecycles".
    if (!/All lifecycles/.test((await this.lifecycleFilter.textContent()) ?? "")) {
      await this.lifecycleFilter.click();
      await this.page.getByRole("option", { name: "All lifecycles" }).click();
    }
    return this;
  }

  row(text: string): Locator {
    return this.page.getByRole("row").filter({ hasText: text });
  }

  async searchFor(text: string): Promise<void> {
    const loaded = this.page.waitForResponse((r) => r.url().includes("/risk-register/list") && r.url().includes("search="), { timeout: 20_000 });
    await this.search.fill(text);
    await loaded;
  }

  async openAddForm(): Promise<void> {
    await this.addScenario.click();
    await this.page.getByRole("menuitem", { name: "Manually" }).click();
    await expect(this.dialog).toBeVisible();
  }

  /** Step 1: name, owner (first one offered), first control, first category, status, identified date. */
  async fillStep1(name: string, opts: { description?: string; status?: "Open" | "Closed" } = {}): Promise<void> {
    const d = this.dialog;
    await d.locator("#risk-scenario-name").fill(name);
    if (opts.description) await d.locator("#risk-scenario-description").fill(opts.description);

    await d.getByRole("group", { name: "Owner" }).getByRole("combobox").click();
    await this.page.getByRole("option").first().click();

    await d.locator("#risk-scenario-controls-trigger").click();
    await this.page.locator('[id^="control-option-"]').first().click();
    await this.page.keyboard.press("Escape");

    await d.locator("#risk-scenario-category-trigger").click();
    await this.page.getByRole("option").first().click();

    if (opts.status) {
      await d.locator("#risk-scenario-status").click();
      await this.page.getByRole("option", { name: opts.status, exact: true }).click();
    }

    await d.getByRole("group", { name: "Identified on" }).getByRole("button").click();
    await this.page.locator('[data-today="true"] button, .rdp-today button').first().click();
  }

  async next(): Promise<void> {
    await this.dialog.getByRole("button", { name: "Next" }).click();
  }

  /** Step 2: the sliders start unset; arrow keys move them to the wanted value. */
  async setScore(slider: "Likelihood" | "Impact", value: number): Promise<void> {
    const handle = this.dialog.getByRole("slider").nth(slider === "Likelihood" ? 0 : 1);
    await handle.focus();
    await this.page.keyboard.press("Home");
    for (let i = 1; i < value; i++) await this.page.keyboard.press("ArrowRight");
  }

  /** Clicks the final submit button and returns the API status. */
  async submit(): Promise<number> {
    const sent = this.page.waitForResponse((r) => r.url().includes("/risk-register/create") && r.request().method() === "POST");
    await this.dialog.getByRole("button", { name: /^(Save|Create|Add|Submit)/ }).last().click();
    return (await sent).status();
  }

  /** Opens a scenario from the list and deletes it from the detail page's actions menu. */
  async deleteFromDetail(name: string): Promise<number> {
    await this.row(name).getByText(name, { exact: true }).click();
    await this.page.waitForURL(/\/risk\/register\/[0-9a-f-]{36}/);
    await this.page.getByRole("button", { name: "Risk actions" }).click();
    await this.page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = this.page.getByRole("dialog").filter({ has: this.page.getByRole("heading", { name: "Delete risk" }) });
    await expect(confirm).toContainText(name);
    const sent = this.page.waitForResponse((r) => /\/risk-register\/[0-9a-f-]{36}$/.test(r.url()) && r.request().method() === "DELETE");
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    return (await sent).status();
  }
}
