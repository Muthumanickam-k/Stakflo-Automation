import { expect, type Locator, type Page } from "@playwright/test";

/** /policies/my-approvals: open a policy, then approve or reject it. */
export class MyApprovalsPage {
  readonly search: Locator;
  readonly dialog: Locator;
  constructor(readonly page: Page) {
    this.search = page.getByPlaceholder("Search by name or department");
    this.dialog = page.getByRole("dialog");
  }

  async openPolicy(title: string): Promise<void> {
    await this.page.goto("/policies/my-approvals");
    await this.search.fill(title);
    const row = this.page.getByRole("row").filter({ hasText: title }).first();
    await expect(row, `"${title}" waits for approval`).toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(this.dialog.getByRole("button", { name: /^(Approve|Approved|Rejected|Close|Cancel)/ }).first()).toBeVisible({ timeout: 60_000 });
  }

  private async decide(endpoint: string, click: () => Promise<void>): Promise<void> {
    const sent = this.page.waitForResponse((r) => r.url().includes(endpoint) && r.request().method() === "POST");
    await click();
    expect((await sent).status(), endpoint).toBe(200);
  }

  async approve(): Promise<void> {
    await this.dialog.getByRole("button", { name: "Approve", exact: true }).click();
    await this.decide("policies/approved", () => this.page.getByRole("dialog").last().getByRole("button", { name: "Confirm", exact: true }).click());
  }

  /** The confirm button stays disabled until a reason is typed. */
  async reject(reason: string): Promise<void> {
    await this.dialog.getByRole("button", { name: "Reject", exact: true }).click();
    const confirm = this.page.getByRole("button", { name: "Confirm Rejection" });
    await expect(confirm).toBeDisabled();
    await this.page.locator("#policy-rejection-reason").fill(reason);
    await this.decide("policies/rejected", () => confirm.click());
  }
}
