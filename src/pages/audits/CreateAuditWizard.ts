import { expect, type Locator, type Page } from "@playwright/test";

export type WizardInput = {
  framework: string;
  type: "internal" | "external";
  title: string;
  /** Internal: the user chosen as auditor (matched by name; "Self" is the signed-in user). */
  internalAuditor?: string;
  /** External: the auditor's details and organization. */
  external?: { name: string; email: string; organization: string };
  /** External with several auditors: each with the categories assigned to them (overrides `external`'s name and email). */
  externals?: { name: string; email: string; categories?: string[] }[];
  /** Free-text scope items typed on the Scope Details step. */
  scope?: { inScope?: string[]; outScope?: string[]; /** Frameworks with control categories: categories moved to "Out of Scope" in the picker. */ outCategories?: string[] };
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The "Create Audit" dialog: 1 Audit Details, 2 Scope Details, 3 Auditor Details, 4 Audit Dates. */
export class CreateAuditWizard {
  readonly dialog: Locator;
  constructor(readonly page: Page) {
    // The step names are split over two lines in the progress bar, so find the dialog by its "Create Audit" title.
    this.dialog = page.getByRole("dialog").filter({ hasText: /(Create|Edit) Audit/ });
  }

  async open(): Promise<this> {
    await this.page.getByRole("button", { name: "Create Audit" }).first().click();
    await expect(this.dialog).toBeVisible();
    return this;
  }

  /** Step 1: framework, audit type, title. */
  async details(input: Pick<WizardInput, "framework" | "type" | "title">): Promise<void> {
    await this.dialog.getByRole("combobox").filter({ hasText: /Select framework|framework/i }).first().click();
    await this.page.getByPlaceholder("Search framework").fill(input.framework);
    await this.page.getByRole("option", { name: new RegExp(escapeRegExp(input.framework), "i") }).first().click();
    await this.dialog.getByText(input.type === "internal" ? "Internal" : "External", { exact: true }).click();
    await this.dialog.getByPlaceholder("Enter audit title").fill(input.title);
    await this.next();
  }

  /**
   * Step 2 (scope). A framework with control categories (ISO/IEC 27001) shows In Scope / Out of Scope buttons with every
   * category already in scope: categories can be moved out in the picker. A framework without categories shows
   * "Enter in scope" / "Enter out of scope" inputs, and at least one in-scope item is required to continue.
   */
  async scope(scope: WizardInput["scope"] = {}): Promise<void> {
    await expect(this.dialog.getByText("Loading scope categories...")).toBeHidden({ timeout: 30_000 });
    const inInput = this.dialog.getByPlaceholder("Enter in scope");
    if (await inInput.count()) {
      const items = scope.inScope?.length ? scope.inScope : ["E2E in scope"];
      for (const item of items) {
        await inInput.fill(item);
        await inInput.locator("xpath=following-sibling::button").click();
      }
      for (const item of scope.outScope ?? []) {
        const outInput = this.dialog.getByPlaceholder("Enter out of scope");
        await outInput.fill(item);
        await outInput.locator("xpath=following-sibling::button").click();
      }
    } else if (scope.outCategories?.length) {
      await this.dialog.getByRole("button", { name: /^Out of Scope/ }).click();
      const picker = this.page.getByRole("dialog").filter({ hasText: "Reviewed in this audit" }); // the wizard itself also contains "Scope Details"
      await expect(picker).toBeVisible();
      for (const category of scope.outCategories) {
        // The category is on the in-scope side first: tick it there, then move it out.
        // A category row is a label holding the category name and a count, so find the label by its exact name text.
        await picker.locator("label").filter({ has: this.page.getByText(category, { exact: true }) }).first().getByRole("checkbox").check();
      }
      await picker.getByRole("button", { name: /Move out/ }).click();
      await picker.getByRole("button", { name: "Done" }).click();
      await this.page.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(picker).toBeHidden();
    }
    await this.next();
  }

  /** Step 3: internal POC (the signed-in user, "Self"), then the auditor(s) and the auditor organization. */
  async auditors(input: Pick<WizardInput, "type" | "internalAuditor" | "external" | "externals">): Promise<void> {
    await this.dialog.getByRole("combobox").filter({ hasText: "Select internal POC" }).click();
    await this.page.getByRole("option", { name: /^Self/ }).click();
    if (input.type === "internal") {
      await this.dialog.getByRole("combobox", { name: "Auditor" }).click();
      // The search matches "<name> <email>", not the "Self" label: search only when a name is given.
      if (input.internalAuditor) await this.page.getByPlaceholder("Search auditor").fill(input.internalAuditor);
      await this.page.getByRole("option", { name: input.internalAuditor ? new RegExp(escapeRegExp(input.internalAuditor), "i") : /^Self/ }).first().click();
    } else {
      const ext = input.external!;
      await this.dialog.getByPlaceholder("Enter auditor organization").fill(ext.organization);
      const people = input.externals ?? [{ name: ext.name, email: ext.email }];
      for (const [i, person] of people.entries()) {
        if (i > 0) await this.dialog.getByRole("button", { name: "Add More Auditor" }).click();
        await this.dialog.getByPlaceholder("Enter name").nth(i).fill(person.name);
        await this.dialog.getByPlaceholder("Enter email").nth(i).fill(person.email);
        // Categories are assigned per auditor; a category taken by one auditor is disabled for the others.
        const card = this.dialog.locator("div.rounded-lg.border").filter({ hasText: `Auditor ${i + 1}` }).last();
        for (const category of person.categories ?? []) await card.getByRole("checkbox", { name: category, exact: true }).check();
      }
    }
    await this.next();
  }

  /** Step 4: the audit date range (first and last selectable day of the month shown), then Create Audit. */
  async dates(): Promise<void> {
    await this.dialog.getByRole("button", { name: /Select audit date/ }).click();
    const days = this.page.locator('[role="gridcell"] button:not([disabled])');
    await days.first().click();
    await days.last().click();
    await this.page.keyboard.press("Escape");
    await this.dialog.getByRole("button", { name: "Create Audit" }).click();
  }

  /** Edit Audit (opened from a card's menu): new title on step 1, then through the steps to Update Audit. */
  async edit(newTitle: string): Promise<void> {
    await this.dialog.getByPlaceholder("Enter audit title").fill(newTitle);
    await this.next(); // scope
    await this.next(); // auditors
    await this.next(); // dates
    await this.dialog.getByRole("button", { name: "Update Audit" }).click();
  }

  /** Runs every step. */
  async create(input: WizardInput): Promise<void> {
    await this.details(input);
    await this.scope(input.scope);
    await this.auditors(input);
    await this.dates();
    await expect(this.dialog).toBeHidden({ timeout: 60_000 });
  }

  async next(): Promise<void> {
    await this.dialog.getByRole("button", { name: /^Continue/ }).click();
  }

  /** The radio of an audit type is disabled when the rule forbids it (one per framework, external needs internal). */
  typeOption(type: "internal" | "external"): Locator {
    return this.dialog.getByRole("radio", { name: type === "internal" ? "Internal" : "External" });
  }
}
