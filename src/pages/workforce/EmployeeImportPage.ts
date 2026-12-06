import { expect, type Locator, type Page } from "@playwright/test";

/** /employees/upload-employee and its import preview (approve staged rows). */
export class EmployeeImportPage {
  readonly fileInput: Locator;
  readonly submitButton: Locator;
  readonly approveButton: Locator;

  constructor(readonly page: Page) {
    this.fileInput = page.locator('input[type="file"]').first();
    this.submitButton = page.getByRole("button", { name: "Submit", exact: true });
    this.approveButton = page.getByRole("button", { name: /^Approve \(\d+\)$/ });
  }

  /** Uploads and returns the API status. */
  async upload(file: { name: string; mimeType: string; buffer: Buffer }): Promise<number> {
    await expect(this.submitButton).toBeVisible({ timeout: 30_000 });
    await this.fileInput.setInputFiles(file);
    const sent = this.page.waitForResponse((r) => r.url().includes("/employee/bulk-upload"), { timeout: 60_000 });
    await this.submitButton.click();
    return (await sent).status();
  }

  async approve(email: string): Promise<void> {
    await expect(this.page).toHaveURL(/import-preview/);
    const row = this.page.getByRole("row").filter({ hasText: email });
    await row.getByRole("checkbox").check();
    const sent = this.page.waitForResponse((r) => r.url().includes("/employee/import-staging/approve"));
    await this.approveButton.click();
    expect((await sent).status(), "approve").toBe(200);
  }
}
