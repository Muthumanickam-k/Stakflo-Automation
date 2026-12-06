import { expect, type Locator, type Page } from "@playwright/test";

/** Vendor portal: /tprm-profile. A newly registered vendor must confirm their details once. */
export class VendorProfilePage {
  static readonly URL = /\/tprm-profile/;
  readonly confirmButton: Locator;
  constructor(readonly page: Page) {
    this.confirmButton = page.getByRole("button", { name: "Confirm", exact: true });
  }

  /** Confirms the profile when the vendor is still on the first-login page; no-op otherwise. */
  async confirmIfNeeded(): Promise<boolean> {
    if (!VendorProfilePage.URL.test(this.page.url())) return false;
    await expect(this.confirmButton).toBeEnabled({ timeout: 30_000 });
    const saved = this.page.waitForResponse((r) => r.url().includes("/vendor/profile-update") && r.request().method() === "POST");
    await this.confirmButton.click();
    expect((await saved).status(), "profile-update").toBe(200);
    await this.page.waitForURL(/\/tprm-select-provider|\/tprm-assessment-questions/);
    return true;
  }
}

/** Vendor portal: Select Provider (AI pre-fill) step. */
export class VendorSelectProviderPage {
  static readonly URL = /\/tprm-select-provider/;
  readonly heading: Locator;
  readonly skipButton: Locator;
  readonly skipDialogTitle: Locator;
  readonly skipAndContinue: Locator;

  constructor(readonly page: Page) {
    this.heading = page.getByRole("heading", { name: "Do you have any of the following?" });
    this.skipButton = page.getByRole("button", { name: "Skip", exact: true });
    this.skipDialogTitle = page.getByRole("heading", { name: "Skip AI pre-fill?" });
    this.skipAndContinue = page.getByRole("button", { name: "Skip and continue" });
  }

  /** "Skip" -> "Skip and continue": answer manually without AI pre-fill. */
  async skipAiPrefill(): Promise<void> {
    await this.skipButton.click();
    await expect(this.skipDialogTitle).toBeVisible();
    await this.skipAndContinue.click();
  }
}

/** Vendor portal: the question screen (/tprm-assessment-questions and the assessment-view route). */
export class VendorQuestionsPage {
  static readonly URL = /\/tprm-assessment-questions/;
  readonly submitButton: Locator;
  readonly resubmitButton: Locator;
  readonly confirmSubmit: Locator;
  readonly submitDialog: Locator;
  readonly rejectedTab: Locator;
  readonly historyDialog: Locator;

  constructor(readonly page: Page) {
    this.submitButton = page.getByRole("button", { name: "Submit", exact: true });
    this.resubmitButton = page.getByRole("button", { name: "Resubmit", exact: true });
    this.submitDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Submit Assessment" }) });
    this.confirmSubmit = page.getByRole("button", { name: "Confirm & Submit" });
    this.rejectedTab = page.getByRole("tab", { name: /^Rejected/ });
    this.historyDialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Rejection history" }) });
  }

  /**
   * Opens the question list. The route guard redirects vendors who have not chosen an AI option yet
   * to Select Provider, so wait for whichever screen settles and skip the pre-fill when it is offered.
   */
  async enter(): Promise<void> {
    const provider = new VendorSelectProviderPage(this.page);
    await this.page.goto("/tprm-assessment-questions");
    await expect(provider.heading.or(this.page.getByRole("row").nth(1))).toBeVisible({ timeout: 30_000 });
    if (await provider.heading.isVisible()) await provider.skipAiPrefill();
    await expect(this.page).toHaveURL(VendorQuestionsPage.URL);
  }

  /** The question screen of one assessment; reachable in any status (the guarded route is not). */
  async openAssessment(assessmentId: string): Promise<void> {
    await this.page.goto(`/tprm-assessment-list/assessment-view/${assessmentId}`);
  }

  /** Table row holding a question (questions are grouped by department). */
  question(text: string): Locator {
    return this.page.getByRole("row").filter({ hasText: text });
  }

  /** Clicks an answer option inside the question's row and waits for the save call. */
  async answer(questionText: string, option: string): Promise<void> {
    const row = this.question(questionText);
    await expect(row, `question "${questionText}"`).toBeVisible();
    const saved = this.page.waitForResponse(
      (r) => r.url().includes("/vendor/assessment/questions/store") && r.request().method() === "POST",
    );
    await row.getByText(option, { exact: true }).click();
    expect((await saved).status(), `save answer "${option}"`).toBe(200);
  }

  /** Opens "Activity (n)" for a question and asserts the admin's rejection reason is listed. */
  async expectRejectionReason(questionText: string, reason: string, count = 1): Promise<void> {
    await this.question(questionText).getByRole("button", { name: `Activity (${count})` }).click();
    await expect(this.historyDialog.getByText(reason)).toBeVisible();
    await this.historyDialog.getByRole("button", { name: "Close", exact: true }).first().click();
  }

  /**
   * Submit (or Resubmit) and confirm; returns the /complete response. In a resubmit cycle the
   * button only shows on the Rejected tab.
   */
  async submit() {
    if ((await this.rejectedTab.count()) > 0 && !(await this.submitButton.isVisible())) await this.rejectedTab.click();
    const button = (await this.resubmitButton.isVisible()) ? this.resubmitButton : this.submitButton;
    await expect(button).toBeEnabled();
    await button.click();
    await expect(this.submitDialog).toBeVisible();
    const done = this.page.waitForResponse((r) => /\/vendor\/assessment\/[^/]+\/complete$/.test(r.url()), { timeout: 60_000 });
    await this.confirmSubmit.click();
    return done;
  }
}

/** Vendor portal: /tprm-assessment-list. */
export class VendorAssessmentListPage {
  constructor(readonly page: Page) {}

  async open(): Promise<this> {
    await this.page.goto("/tprm-assessment-list");
    return this;
  }

  /** Row whose Status cell matches (e.g. /completed/i). */
  rowWithStatus(status: RegExp): Locator {
    return this.page.getByRole("row").filter({ hasText: status }).first();
  }
}

export type ProviderChoice = "Trust Center" | "Compliance Framework" | "Policy and related documents";

/** Vendor portal: Select Provider wizard (trust center URL, compliance certificates, policy documents). */
export class ProviderWizardPage {
  static readonly URL = /\/tprm-select-provider/;
  readonly heading: Locator;
  readonly next: Locator;
  readonly submit: Locator;
  readonly trustCenterUrl: Locator;
  readonly policyFiles: Locator;
  readonly certificateFile: Locator;
  readonly certificateIssuedBy: Locator;

  constructor(readonly page: Page) {
    this.heading = page.getByRole("heading", { name: "Do you have any of the following?" });
    this.next = page.getByRole("button", { name: "Next" });
    this.submit = page.getByRole("button", { name: "Submit", exact: true });
    this.trustCenterUrl = page.locator("#trustcenter-url");
    this.policyFiles = page.locator("#policy-files");
    this.certificateFile = page.locator("#file-0");
    this.certificateIssuedBy = page.getByPlaceholder("Issued By");
  }

  /** Opens the wizard fresh (clears the "AI step done" flags the portal keeps in localStorage). */
  async open(): Promise<this> {
    await this.page.goto("/tprm-profile");
    await this.page.evaluate(() => {
      localStorage.removeItem("llm_provider");
      localStorage.removeItem("llm_status");
    });
    await this.page.goto("/tprm-select-provider");
    await expect(this.heading).toBeVisible();
    return this;
  }

  /** Ticks the given sources and enters the wizard. */
  async start(...choices: ProviderChoice[]): Promise<void> {
    for (const choice of choices) await this.page.getByText(choice, { exact: true }).click();
    await this.next.click();
  }

  /** Message shown under a wizard field. */
  message(text: string | RegExp): Locator {
    return this.page.getByText(text);
  }

  /**
   * Intercepts the real "start AI processing" call so a valid submission can be tested without
   * starting the AI. `body()` returns the multipart payload the portal sent (or null).
   */
  async mockProcess(): Promise<{ body: () => string | null }> {
    let body: string | null = null;
    await this.page.route("**/vendor/llm-process/process", async (route) => {
      // Multipart bodies may hold non-UTF-8 bytes (files), so read the raw buffer.
      body = route.request().postDataBuffer()?.toString("latin1") ?? route.request().postData();
      await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ success: true, message: "mocked by e2e", data: {} }) });
    });
    return { body: () => body };
  }
}

/** Vendor portal: /tprm-profile as a confirmed vendor ("Update" form). */
export class ProfileFormPage {
  readonly organizationName: Locator;
  readonly contactName: Locator;
  readonly website: Locator;
  readonly phone: Locator;
  readonly update: Locator;

  constructor(readonly page: Page) {
    this.organizationName = page.locator('input[name="name"]');
    this.contactName = page.locator('input[name="pocname"]');
    this.website = page.locator("#website");
    this.phone = page.locator('input[name="phone"]');
    this.update = page.getByRole("button", { name: /^(Update|Confirm)$/ });
  }

  async open(): Promise<this> {
    await this.page.goto("/tprm-profile");
    await expect(this.organizationName).not.toHaveValue("", { timeout: 30_000 });
    return this;
  }

  /** Types into a field, then leaves it so its validation message shows. */
  async type(field: Locator, value: string): Promise<void> {
    await field.fill(value);
    await field.blur();
  }

  message(text: string | RegExp): Locator {
    return this.page.getByText(text);
  }
}
