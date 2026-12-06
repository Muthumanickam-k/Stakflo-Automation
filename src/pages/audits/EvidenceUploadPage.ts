import { expect, type Locator, type Page } from "@playwright/test";
import type { EvidenceFile } from "../../audits/evidenceFiles";

/** Admin portal, Evidence module: find an evidence item, open it and upload documents to it. */
export class EvidenceUploadPage {
  readonly search: Locator;
  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name");
  }

  async open(): Promise<this> {
    await this.page.goto("/evidence/all-evidence");
    await expect(this.search).toBeVisible({ timeout: 45_000 });
    return this;
  }

  /** Create Evidence: title and description, then Submit. Returns once the dialog has closed. */
  async createEvidence(title: string, description: string): Promise<void> {
    await this.page.getByRole("button", { name: "Create Evidence" }).first().click();
    const dialog = this.page.getByRole("dialog").filter({ hasText: "Create Evidence" });
    await expect(dialog).toBeVisible();
    await dialog.locator("#evidence-title").fill(title);
    await dialog.locator("#evidence-description").fill(description);
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
  }

  /** On an opened evidence item: Link controls -> search the control -> tick it -> confirm. */
  async linkControl(controlName: string): Promise<void> {
    await this.page.getByRole("tab", { name: /^Controls/ }).first().click();
    await this.page.getByRole("button", { name: "Link controls" }).first().click();
    const dialog = this.page.getByRole("dialog").filter({ hasText: "Add Controls" });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    // The box under "Select Criteria" is a search field ("Search by control"); the matching controls list below it.
    await dialog.getByPlaceholder("Search by control").fill(controlName);
    const box = dialog.getByRole("checkbox").first();
    await expect(box).toBeVisible({ timeout: 20_000 });
    await box.check();
    await dialog.getByRole("button", { name: "Add Controls", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
  }

  /** Opens an evidence item straight from its id (the id the audit requirement lists), on its Requirements tab. */
  async openById(evidenceId: string): Promise<void> {
    await this.page.goto(`/evidence/${evidenceId}`);
    const upload = this.page.getByRole("button", { name: "Upload Documents" });
    const tab = this.page.getByRole("tab", { name: /Requirements/ }).first();
    await expect(upload.or(tab)).toBeVisible({ timeout: 45_000 });
    if (!(await upload.isVisible())) await tab.click();
    await expect(upload).toBeVisible({ timeout: 30_000 });
  }

  /** Searches the list by name and opens the evidence item (its details sheet). */
  async openItem(name: string): Promise<void> {
    await this.search.fill(name);
    const row = this.page.getByRole("row").filter({ hasText: name }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(this.page.getByRole("tab", { name: /Requirements/ }).first()).toBeVisible({ timeout: 30_000 });
  }

  /**
   * Upload Documents -> choose the files -> "Continue to document details" -> a name for each -> Submit.
   * The dialog takes up to a fixed number of documents at once, so the files are sent in batches.
   */
  async uploadDocuments(files: EvidenceFile[], batchSize = 5): Promise<void> {
    for (let start = 0; start < files.length; start += batchSize) {
      const batch = files.slice(start, start + batchSize);
      // The button is on the panel's Evidences tab (the panel may be showing Controls).
      const upload = this.page.getByRole("button", { name: "Upload Documents" });
      if (!(await upload.isVisible())) await this.page.getByRole("tab", { name: /^Evidences/ }).first().click();
      await upload.click();
      const dialog = this.page.getByRole("dialog").filter({ hasText: "Upload Evidence" });
      await expect(dialog).toBeVisible();
      await dialog.locator('input[type="file"]').first().setInputFiles(batch);
      await expect(dialog.getByText(`${batch.length} file(s) selected`)).toBeVisible();
      await dialog.getByRole("button", { name: /Continue to document details/ }).click();
      const names = dialog.getByPlaceholder("Document name");
      await expect(names.first()).toBeVisible();
      for (const [i, file] of batch.entries()) await names.nth(i).fill(file.name);
      const done = this.page.waitForResponse((r) => r.url().includes("/evidence/collection") && r.request().method() === "POST", { timeout: 120_000 });
      await dialog.getByRole("button", { name: "Submit" }).click();
      expect((await done).status(), "evidence/collection").toBe(200);
      await expect(dialog).toBeHidden({ timeout: 30_000 });
      // "<n> documents uploaded successfully." with an Ok button: it blocks the next upload until closed.
      await expect(this.page.getByText(/documents? uploaded successfully/)).toBeVisible({ timeout: 30_000 });
      await this.page.getByRole("button", { name: "Ok", exact: true }).click();
    }
  }
}
