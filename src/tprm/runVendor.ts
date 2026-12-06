import type { Browser } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import { apiLogin } from "../auth/apiAuth";
import { loginUi } from "../auth/login";
import { prepareContext, type SessionManager } from "../auth/sessions";
import { env } from "../config/env";
import { getUser, overrideUser } from "../config/users";
import { deleteMailFor, mailAlias, mailboxConfigured, waitForMailLink } from "../mail/mailbox";
import { VendorProfilePage } from "../pages/tprm/VendorPortalPages";
import { VendorRegistrationPage } from "../pages/tprm/VendorRegistrationPage";
import { strongPassword, uniqueName } from "../utils/data";
import type { AnchorVendor } from "./anchorVendor";
import { buildPayload, TPRM } from "./tprmData";
import { VendorAdminApi } from "./VendorApi";

/** A new vendor per run needs the test mailbox. TPRM_FRESH_VENDOR=false keeps the permanent anchor vendor. */
export const freshVendorEnabled = () => mailboxConfigured() && process.env.TPRM_FRESH_VENDOR !== "false";

export interface RunVendor {
  anchor: AnchorVendor;
  remove: () => Promise<void>;
}

/**
 * Adds a vendor, registers them from the invite email and confirms their profile, then makes them
 * the "vendor" identity and the anchor vendor for this worker. `remove` deletes the vendor and mail.
 */
export async function createRunVendor(browser: Browser, sessions: SessionManager, workerIndex: number): Promise<RunVendor> {
  const name = uniqueName("run-vendor", workerIndex);
  const email = mailAlias(name.toLowerCase());
  const password = strongPassword();
  const savedSession = path.join(env.authDir, `worker-${workerIndex}`, "vendor.json");
  const forgetSession = () => {
    sessions.invalidate("vendor");
    fs.rmSync(savedSession, { force: true });
  };
  const original = { email: TPRM.anchorVendor.email, business_name: TPRM.anchorVendor.business_name };

  // A private admin session, so removing the vendor later cannot disturb any test's admin session.
  const adminSession = await apiLogin(getUser("admin"));
  const admin = new VendorAdminApi(adminSession.api);

  const remove = async () => {
    try {
      const vendor = await admin.findByEmail(email);
      if (vendor) {
        const res = await admin.remove(vendor.id);
        if (!res.ok) console.warn(`Could not remove vendor ${email}: ${res.status} ${res.message ?? ""}`);
      }
      await deleteMailFor(email);
    } finally {
      overrideUser("vendor", null);
      Object.assign(TPRM.anchorVendor, original);
      forgetSession();
      await adminSession.context.dispose();
    }
  };

  try {
    Object.assign(TPRM.anchorVendor, { email, business_name: name });
    await admin.createAndFind(await buildPayload(admin.api, TPRM.anchorVendor));
    const link = await waitForMailLink(email, /\/vendor\/verify-link\?_token=/);

    overrideUser("vendor", { email, password });
    forgetSession();
    const context = await browser.newContext({ baseURL: env.baseUrl, reducedMotion: "reduce" });
    try {
      await prepareContext(context);
      const page = await context.newPage();
      const form = new VendorRegistrationPage(page);
      await form.openInvite(link);
      await form.submit(password);
      await page.waitForURL(/\/tprm-login/);
      await loginUi(page, getUser("vendor"));
      await new VendorProfilePage(page).confirmIfNeeded();
    } finally {
      await context.close();
    }

    const vendor = (await admin.findByEmail(email))!;
    const assessment = await admin.latestAssessment(vendor.id);
    return { anchor: { vendor, assessmentId: assessment.id, registered: true, created: true }, remove };
  } catch (error) {
    await remove().catch(() => undefined);
    throw error;
  }
}
