import { expect, type Locator, type Page } from "@playwright/test";
import { pickDate } from "./DatePickerField";

export interface AddVendorForm {
  dataExposure?: "High" | "Medium" | "Low";
  organizationName?: string;
  representativeName?: string;
  email?: string;
  website?: string;
  category?: string;
  subCategory?: string;
  contractStart?: string; // yyyy-MM-dd
  contractEnd?: string;
  assessmentDue?: string;
  phone?: string;
  address?: string;
  countryHeadquarters?: string;
  countryIncorporation?: string;
}

/** /tprm/inventory — vendor list and the "Add New Vendor" dialog. */
export class VendorInventoryPage {
  static readonly PATH = "/tprm/inventory";
  readonly addVendorButton: Locator;
  readonly dialog: Locator;
  readonly createButton: Locator;

  constructor(readonly page: Page) {
    this.addVendorButton = page.getByRole("button", { name: "Add New Vendor" });
    this.dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Add New Vendor" }) });
    this.createButton = this.dialog.getByRole("button", { name: "Create", exact: true });
  }

  async open(): Promise<this> {
    await this.page.goto(VendorInventoryPage.PATH);
    await expect(this.addVendorButton).toBeVisible();
    return this;
  }

  async openAddVendor(): Promise<void> {
    await this.addVendorButton.click();
    await expect(this.dialog).toBeVisible();
  }

  /** Comboboxes in dialog order: category, sub-category, country (HQ), country (incorporation). */
  private combobox(index: 0 | 1 | 2 | 3): Locator {
    return this.dialog.getByRole("combobox").nth(index);
  }

  private async chooseFromCommand(index: 0 | 2 | 3, text: string): Promise<void> {
    await this.combobox(index).click();
    const list = this.page.locator("[cmdk-list]").last();
    await this.page.locator("[cmdk-input]").last().fill(text);
    await list.getByRole("option", { name: text, exact: true }).click();
  }

  async fill(f: AddVendorForm): Promise<void> {
    const d = this.dialog;
    if (f.dataExposure) await d.getByLabel(f.dataExposure, { exact: true }).check();
    if (f.organizationName !== undefined) await d.locator("#vName").fill(f.organizationName);
    if (f.representativeName !== undefined) await d.locator("#repName").fill(f.representativeName);
    if (f.email !== undefined) await d.locator("#email").fill(f.email);
    if (f.website !== undefined) await d.locator("#website").fill(f.website);
    if (f.category) await this.chooseFromCommand(0, f.category);
    if (f.subCategory) {
      await this.combobox(1).click();
      await this.page.getByRole("option", { name: f.subCategory, exact: true }).click();
    }
    if (f.contractStart) await pickDate(this.page, d.getByRole("button", { name: "Select start date" }), f.contractStart);
    if (f.contractEnd) await pickDate(this.page, d.getByRole("button", { name: "Select end date" }), f.contractEnd);
    if (f.assessmentDue) await pickDate(this.page, d.getByRole("button", { name: "Select assessment due date" }), f.assessmentDue);
    if (f.phone !== undefined) await d.locator("#phone").fill(f.phone);
    if (f.address !== undefined) await d.locator("#address").fill(f.address);
    if (f.countryHeadquarters) await this.chooseFromCommand(2, f.countryHeadquarters);
    if (f.countryIncorporation) await this.chooseFromCommand(3, f.countryIncorporation);
  }

  async submit(): Promise<void> {
    await this.createButton.click();
  }

  /** Clicks Create and returns the /vendor/store response. */
  async submitAndWaitForResponse() {
    const response = this.page.waitForResponse((r) => r.url().includes("/vendor/store") && r.request().method() === "POST");
    await this.submit();
    return response;
  }

  /** Whole flow: open the dialog, fill the form, submit; returns the /vendor/store response. */
  async addVendor(form: AddVendorForm) {
    await this.openAddVendor();
    await this.fill(form);
    return this.submitAndWaitForResponse();
  }

  /** Text shown inside the dialog (validation or server message). */
  message(text: string | RegExp, opts: { exact?: boolean } = {}): Locator {
    return this.dialog.getByText(text, opts);
  }

  field(id: "vName" | "repName" | "email" | "website" | "phone" | "address"): Locator {
    return this.dialog.locator(`#${id}`);
  }

  /** True when any /vendor/store request is made while the callback runs. */
  watchStoreCalls(): { called: () => boolean } {
    let called = false;
    this.page.on("request", (r) => {
      if (r.url().includes("/vendor/store")) called = true;
    });
    return { called: () => called };
  }

  /** A row of the vendor table, matched by any visible text (e.g. the unique business name). */
  row(text: string): Locator {
    return this.page.getByRole("row").filter({ hasText: text });
  }

  async search(text: string): Promise<void> {
    const box = this.page.getByPlaceholder(/search/i).first();
    await box.fill(text);
  }
}
