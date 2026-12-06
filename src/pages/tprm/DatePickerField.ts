import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The app's DatePicker (Popover + react-day-picker). The trigger is a button showing the placeholder
 * or the formatted date; day cells carry `data-day="yyyy-MM-dd"`.
 */
export async function pickDate(page: Page, trigger: Locator, isoDate: string): Promise<void> {
  await trigger.click();
  const calendar = page.locator(".rdp-root").last();
  await expect(calendar).toBeVisible();
  const day = calendar.locator(`[data-day="${isoDate}"]:not([data-outside]) button`);
  for (let i = 0; i < 36 && !(await day.isVisible()); i += 1) {
    await calendar.locator(".rdp-button_next").click();
  }
  await expect(day, `day ${isoDate} in calendar`).toBeEnabled();
  await day.click();
  await expect(calendar).toBeHidden();
}
