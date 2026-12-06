import { PolicyApi, type Policy } from "../policy/PolicyApi";
import { policyDoc } from "../policy/policyDoc";
import { policyDocx } from "../policy/policyDocx";
import { policyPdf, type PolicyFileOptions } from "../policy/policyFiles";
import { AiPolicyDialog, ImportPolicyDialog, PolicyLibraryPage } from "../pages/policy/CreatePolicyDialogs";
import { MyApprovalsPage } from "../pages/policy/MyApprovalsPage";
import { PolicyDetailsPage } from "../pages/policy/PolicyDetailsPage";
import { PolicyListPage } from "../pages/policy/PolicyListPage";
import { uniqueName } from "../utils/data";
import { expect, test as base } from "./test";

/** What the uploaded file looks like: its format, and the owner and approver written inside it. */
export interface ImportOptions extends PolicyFileOptions {
  format?: "pdf" | "docx" | "doc";
}

/** The single approver: the signed-in admin. */
export interface Approver {
  id: string;
  name: string;
  email: string;
}

type PolicyFixtures = {
  policies: PolicyApi;
  approver: Approver;
  /** Archives a policy after the test (policies cannot be deleted). */
  archiveAfter: (policy: { id: string }) => void;
  /** Imports a file on screen and returns the created policy. */
  importPolicy: (title?: string, opts?: ImportOptions) => Promise<Policy>;
  /** An imported policy given its one approver on screen, ready to approve or reject. */
  pendingPolicy: Policy;
  policyList: PolicyListPage;
  policyDetails: PolicyDetailsPage;
  policyLibrary: PolicyLibraryPage;
  importDialog: ImportPolicyDialog;
  aiDialog: AiPolicyDialog;
  approvals: MyApprovalsPage;
};

export const test = base.extend<PolicyFixtures>({
  role: "admin",

  policies: async ({ api }, use) => use(new PolicyApi(api)),
  approver: async ({ policies }, use) => {
    const me = await policies.me();
    await use({ ...me, name: me.name || me.email });
  },
  archiveAfter: async ({ policies, cleanup }, use) => {
    await use((policy) => cleanup.add(`archive policy ${policy.id}`, () => policies.archive(policy.id)));
  },

  importPolicy: async ({ policies, policyList, importDialog, archiveAfter }, use) => {
    await use(async (title = uniqueName("policy"), opts: ImportOptions = {}) => {
      // Read before the page loads: an API call racing the app's token refresh ends the session.
      const before = await policies.ids();
      const refusal = await policies.refusalWatcher();
      const file = opts.format === "doc"
        ? policyDoc(title, Boolean(opts.owner || opts.approver))
        : (opts.format === "docx" ? policyDocx : policyPdf)(title, opts);
      // A fresh access token for the page: the import (upload plus processing) is the first long call of a test, and a
      // saved session can be minutes old. Done here, before the page opens, so the API and the app never refresh together.
      await policies.api.refresh();
      await policyList.open();
      await (await policyList.openCreateMenu()).importPolicies.click();
      await importDialog.chooseFiles(file);
      await importDialog.submit(title);
      const policy = await policies.waitForNewPolicy(before, archiveAfter, undefined, refusal);
      // The engine takes the title from the document and sometimes changes it: it must at least contain the name typed.
      // (It has added a word, and a temporary file name such as "tmpop4udict " in front: POLICY-ISSUES.md item 10.)
      expect.soft(policy.title.toLowerCase().includes(title.toLowerCase()), `the name typed on import is kept (got "${policy.title}")`).toBe(true);
      if (policy.title.toLowerCase() !== title.toLowerCase()) base.info().annotations.push({ type: "title changed on import", description: `typed "${title}", got "${policy.title}"` });
      return policy;
    });
  },

  pendingPolicy: [
    async ({ importPolicy, policies, policyDetails, approver }, use) => {
      const policy = await importPolicy();
      await policyDetails.open(policy.id);
      await policyDetails.edit({ text: "Reviewed by automation.", approverName: approver.name });
      await use(await policies.get(policy.id));
    },
    { timeout: 12 * 60_000 },
  ],

  policyList: async ({ page }, use) => use(new PolicyListPage(page)),
  policyDetails: async ({ page }, use) => use(new PolicyDetailsPage(page)),
  policyLibrary: async ({ page }, use) => use(new PolicyLibraryPage(page)),
  importDialog: async ({ page }, use) => use(new ImportPolicyDialog(page)),
  aiDialog: async ({ page }, use) => use(new AiPolicyDialog(page)),
  approvals: async ({ page }, use) => use(new MyApprovalsPage(page)),
});

export { expect };
