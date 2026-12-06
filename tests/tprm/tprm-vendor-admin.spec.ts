import { expect, test } from "../../src/fixtures/tprm";
import { VendorInventoryPage } from "../../src/pages/tprm/VendorInventoryPage";
import { TPRM, uiFormFor } from "../../src/tprm/tprmData";
import { uniqueEmail, uniqueName } from "../../src/utils/data";

/** TPRM admin UI: the Add New Vendor dialog on /tprm/inventory. */
test.use({ role: "admin" });

test.describe("TPRM add vendor (UI) @tprm", () => {
  test("TPRM-UI-001 admin adds a vendor through the form and sees it in the inventory @p0 @smoke", async ({ page, vendorAdmin, cleanup }) => {
    const name = uniqueName("ui-vendor");
    const email = `${name.toLowerCase()}@${TPRM.disposableVendor.emailDomain}`;
    cleanup.add(`remove vendor ${email}`, () => vendorAdmin.removeIfPresent(email));

    const inventory = await new VendorInventoryPage(page).open();
    const created = await inventory.addVendor(await uiFormFor(vendorAdmin.api, TPRM.disposableVendor, { name, email }));
    expect(created.status()).toBe(201);
    await expect(inventory.dialog).toBeHidden();

    await inventory.search(name);
    await expect(inventory.row(name)).toBeVisible();

    const stored = await vendorAdmin.findByEmail(email);
    expect(stored?.business_name).toBe(name);
    expect((await vendorAdmin.latestAssessment(stored!.id)).data_exposure.toLowerCase()).toBe("low");
  });

  test("TPRM-UI-002 the form blocks submission and explains invalid input @p1 @negative", async ({ page }) => {
    const inventory = await new VendorInventoryPage(page).open();
    await inventory.openAddVendor();
    const store = inventory.watchStoreCalls();

    await test.step("empty form: required messages", async () => {
      await inventory.submit();
      for (const msg of [
        "Data exposure is required",
        "Website Name / URL is required",
        "Representative name is required",
        "Email is required",
        "Category is required",
        "Sub-category is required",
        "Contract start date is required",
        "Contract end date is required",
        "Assessment due date is required",
        "Country headquarters is required",
        "Country incorporation is required",
      ]) {
        await expect.soft(inventory.message(msg, { exact: true }), msg).toBeVisible();
      }
    });

    await test.step("malformed email shows a message", async () => {
      await inventory.fill({ email: "not-an-email" });
      await inventory.submit();
      await expect.soft(inventory.message(/Invalid email/).first()).toBeVisible();
    });

    await test.step("phone input keeps digits only, max 15", async () => {
      await inventory.field("phone").fill("12ab-34 56");
      await expect.soft(inventory.field("phone")).toHaveValue("123456");
      await inventory.field("phone").fill("1234567890123456789");
      await expect.soft(inventory.field("phone")).toHaveValue("123456789012345");
    });

    await test.step("representative name drops digits/symbols and stops at 50 chars", async () => {
      await inventory.field("repName").fill("John Doe 123!@#");
      await expect.soft(inventory.field("repName")).toHaveValue(/^John Doe\s*$/);
      await inventory.field("repName").fill("R".repeat(60));
      await expect.soft(inventory.field("repName")).toHaveValue("R".repeat(50));
    });

    expect(store.called(), "invalid form must not call the API").toBe(false);
  });

  test("TPRM-UI-003 duplicate vendor email shows the server error in the form @p1 @negative", async ({ page, vendorAdmin }) => {
    // API lookups first: once the page is open the SPA refreshes the token, and a concurrent API call would race it.
    const form = await uiFormFor(vendorAdmin.api, TPRM.disposableVendor, { name: uniqueName("ui-dup"), email: TPRM.anchorVendor.email });
    const inventory = await new VendorInventoryPage(page).open();

    const res = await inventory.addVendor(form);
    expect(res.status()).toBe(422);
    await expect(inventory.dialog).toBeVisible();
    await expect(inventory.message("This email is already registered for this organization")).toBeVisible();
  });

  test("TPRM-UI-004 duplicate business name shows the server error in the form @p1 @negative", async ({ page, vendorAdmin }) => {
    // API lookups first: once the page is open the SPA refreshes the token, and a concurrent API call would race it.
    const form = await uiFormFor(vendorAdmin.api, TPRM.disposableVendor, { name: TPRM.anchorVendor.business_name, email: uniqueEmail("ui-dup-name") });
    const inventory = await new VendorInventoryPage(page).open();

    const res = await inventory.addVendor(form);
    expect(res.status()).toBe(422);
    await expect(inventory.message("This business name is already registered for this organization")).toBeVisible();
  });
});
