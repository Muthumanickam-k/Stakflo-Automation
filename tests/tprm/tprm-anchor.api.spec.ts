import { expect, test } from "../../src/fixtures/tprm";
import { ensureAnchorVendor } from "../../src/tprm/anchorVendor";
import { TPRM } from "../../src/tprm/tprmData";

/**
 * TPRM-000: makes sure the long-lived anchor vendor exists (creates it on the first run) and records
 * its IDs in test-data/tprm/state/<env>.json. Safe to run any number of times.
 */
test("TPRM-000 anchor vendor exists and has an assessment @tprm @api @setup", async ({ vendorAdmin }) => {
  const anchor = await ensureAnchorVendor(vendorAdmin);

  expect(anchor.vendor.details?.email?.toLowerCase()).toBe(TPRM.anchorVendor.email.toLowerCase());
  expect(anchor.assessmentId).toBeTruthy();

  test.info().annotations.push({
    type: "anchor",
    description: `${anchor.created ? "Created" : "Reused"} ${anchor.vendor.business_name} (${anchor.vendor.id}); status ${anchor.vendor.details?.status}`,
  });
  if (!anchor.registered) {
    test.info().annotations.push({
      type: "action needed",
      description: `Open the invite sent to ${TPRM.anchorVendor.email}, follow the link and set the password from USER_VENDOR_PASSWORD. Vendor-portal specs are skipped until then.`,
    });
  }
});
