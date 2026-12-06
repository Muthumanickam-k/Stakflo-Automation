import { expect } from "@playwright/test";
import * as path from "node:path";
import { ApiClient } from "../api/ApiClient";
import { env } from "../config/env";
import { getUser } from "../config/users";
import { VendorProfilePage, VendorQuestionsPage } from "../pages/tprm/VendorPortalPages";
import { anchorBlocker, anchorOnce, type AnchorVendor } from "../tprm/anchorVendor";
import { createRunVendor, freshVendorEnabled, type RunVendor } from "../tprm/runVendor";
import { disposablePayload, type VendorPayload } from "../tprm/tprmData";
import { VendorAdminApi, VendorPortalApi, type AssessmentQuestion, type VendorListItem } from "../tprm/VendorApi";
import { acquireFileLock } from "../utils/fileLock";
import { freshLogin, type OwnedSession } from "./contexts";
import { test as base } from "./test";

export interface AnchorAssessment {
  anchor: AnchorVendor;
  assessmentId: string;
  /** Questions of the (freshly reset) assessment. */
  questions: AssessmentQuestion[];
}

export type VendorSession = OwnedSession & {
  /** Vendor-portal API sharing the browser session (one cookie jar, so token refreshes stay in sync). */
  portal: VendorPortalApi;
  questions: VendorQuestionsPage;
};

type TprmFixtures = {
  /**
   * Fresh vendor login in its own browser context, profile confirmed. Depends on `anchorAssessment`
   * because the portal's route guard uses the assessment status cached at login, so the reset must
   * happen first.
   */
  vendorSession: VendorSession;
  /** Admin-side TPRM API (the test's own session when it runs as admin, otherwise a separate admin session). */
  vendorAdmin: VendorAdminApi;
  /** Vendor-portal API signed in as the anchor vendor (separate session from the test's page). */
  vendorPortal: VendorPortalApi;
  /** Creates a disposable vendor (unique name/email) and registers its removal. */
  createVendor: (label: string, overrides?: Partial<VendorPayload>) => Promise<{ payload: VendorPayload; vendor: VendorListItem }>;
  /** Anchor vendor; skips the test with the reason when it cannot be used yet (e.g. invite not accepted). */
  anchor: AnchorVendor;
  /** Anchor assessment reset to a clean slate by the admin. */
  anchorAssessment: AnchorAssessment;
};

type TprmWorkerFixtures = {
  /** Vendor registered for this worker and removed when it finishes; null when the permanent anchor is used. */
  runVendor: RunVendor | null;
};

export const test = base.extend<TprmFixtures, TprmWorkerFixtures>({
  runVendor: [
    async ({ browser, sessions }, use, workerInfo) => {
      if (!freshVendorEnabled()) return use(null);
      const run = await createRunVendor(browser, sessions, workerInfo.parallelIndex);
      try {
        await use(run);
      } finally {
        await run.remove();
      }
    },
    { scope: "worker", timeout: 8 * 60_000 },
  ],

  vendorAdmin: async ({ role, context, apiAs }, use) => {
    // As admin, share the page's cookie jar (token refreshes stay in sync); otherwise use a separate admin session.
    const client: ApiClient =
      role === "admin" ? new ApiClient(context.request, "admin", getUser("admin").orgDomain) : await apiAs("admin");
    await use(new VendorAdminApi(client));
  },

  // Depends on `anchor` so the vendor identity is in place before it signs in.
  vendorPortal: async ({ anchor, apiAs }, use) => {
    void anchor;
    await use(new VendorPortalApi(await apiAs("vendor")));
  },

  createVendor: async ({ vendorAdmin, cleanup }, use) => {
    await use(async (label, overrides = {}) => {
      const payload = await disposablePayload(vendorAdmin.api, label, overrides);
      cleanup.add(`remove vendor ${payload.email}`, () => vendorAdmin.removeIfPresent(payload.email));
      return { payload, vendor: await vendorAdmin.createAndFind(payload) };
    });
  },

  anchor: async ({ vendorAdmin, runVendor }, use) => {
    const anchor = runVendor?.anchor ?? (await anchorOnce(vendorAdmin));
    base.skip(!!anchorBlocker(anchor), anchorBlocker(anchor) ?? "");
    await use(anchor);
  },

  // Fixture setup may wait for the anchor lock and for throttled logins, so it gets its own, longer timeout.
  vendorSession: [
    async ({ browser, anchorAssessment }, use) => {
      void anchorAssessment;
      const session = await freshLogin(browser, "vendor");
      try {
        await new VendorProfilePage(session.page).confirmIfNeeded();
        const user = getUser("vendor");
        await use({
          ...session,
          portal: new VendorPortalApi(new ApiClient(session.context.request, "vendor", user.orgDomain)),
          questions: new VendorQuestionsPage(session.page),
        });
      } finally {
        await session.close();
      }
    },
    { timeout: 5 * 60_000 },
  ],

  anchorAssessment: [
    async ({ anchor, vendorAdmin }, use) => {
      // One shared assessment, many specs: hold a cross-worker lock for the whole test so nobody resets it underneath.
      const release = await acquireFileLock(path.join(env.authDir, "anchor-assessment.lock"));
      try {
        const reset = await vendorAdmin.resetAnswers(anchor.assessmentId);
        expect(reset.status, `reset-answers: ${reset.message}`).toBe(200);
        const questions = await vendorAdmin.questions(anchor.assessmentId);
        expect(questions.length, "anchor assessment has questions").toBeGreaterThan(0);
        await use({ anchor, assessmentId: anchor.assessmentId, questions });
      } finally {
        release();
      }
    },
    { timeout: 25 * 60_000 },
  ],
});

export { expect };
