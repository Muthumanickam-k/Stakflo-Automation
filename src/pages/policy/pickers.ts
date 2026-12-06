import { expect, type Locator, type Page } from "@playwright/test";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Chooses exactly one approver in the approver combobox of a policy form. */
export async function pickApprover(page: Page, form: Locator, approverName: string): Promise<void> {
  await form.getByRole("combobox").filter({ hasText: /Select Approver|Loading approvers/ }).click();
  await page.getByPlaceholder("Search approver").fill(approverName);
  await page.getByRole("option").filter({ hasText: approverName }).first().click();
  // A single-select closes itself; Escape would then close the whole dialog. Only close a popover still open.
  const searchBox = page.getByPlaceholder("Search approver");
  if (await searchBox.isVisible()) await page.keyboard.press("Escape");
}

/**
 * Chooses one department (not "Select All", to keep acknowledgement mail small): the one named, or the first.
 * Name it when someone must receive the policy, e.g. the employee who will acknowledge it.
 */
export async function pickOneWorkforce(page: Page, form: Locator, name?: string): Promise<void> {
  await form.getByRole("combobox").filter({ hasText: /Workforce Assignment/ }).click();
  // Visible only: the edit dialog also has a native <select> whose hidden <option>s (e.g. "Normal") come first.
  const options = page.getByRole("option").filter({ hasNotText: /Select All|Loading|No / }).locator("visible=true");
  const department = name ? options.filter({ hasText: new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`, "i") }).first() : options.first();
  await expect(department, `a workforce department to assign${name ? ` (${name})` : ""}`).toBeVisible();
  await department.click();
  await page.keyboard.press("Escape");
}
