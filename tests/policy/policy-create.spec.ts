import fs from "node:fs";
import path from "node:path";
import { expect, test } from "../../src/fixtures/policy";
import { uniqueName } from "../../src/utils/data";

/** Title of the AI policy submitted by POL-003, read back by POL-003b. */
const PENDING_AI = path.resolve(__dirname, "../../reports/pending-ai-policy.json");

/** The three ways to create a policy, all on screen. */
test.describe("Policy creation @policy @slow", () => {
  test.describe.configure({ timeout: 12 * 60_000 });

  test("POL-001 import a policy file @p0 @smoke", async ({ importPolicy, policyList }) => {
    const policy = await importPolicy();
    expect(policy.policy_versions).toHaveLength(1);
    expect(policy.policy_versions[0].status).not.toBe("published");
    await policyList.open();
    await policyList.searchFor(policy.title);
    await expect(policyList.row(policy.title)).toBeVisible();
  });

  test("POL-002 create from the library with one approver @p0", async ({ policies, policyLibrary, approver, archiveAfter }) => {
    test.skip(process.env.POLICY_LIBRARY_TESTS !== "true", "set POLICY_LIBRARY_TESTS=true (uses up a library template)");
    const used = new Set((await policies.list()).map((p) => p.title));
    const template = (await policies.libraryTemplates()).find((t) => !used.has(t.title));
    test.skip(!template, "every library template is already used in this organization");

    await policyLibrary.open();
    await policyLibrary.add(template!.title, approver.name);
    const policy = await policies.waitForPolicy(template!.title, archiveAfter);
    expect(policy.policy_versions[0].status).not.toBe("published");
    expect(policy.policy_versions[0].approvers.map((a) => a.approver_id)).toEqual([approver.id]);
  });

  // AI generation is asynchronous: POL-003 submits and checks the app's "in progress" message, then records
  // the title. POL-003b (run later, in the same run or a later one) checks the policy appeared and archives it.
  test("POL-003 submit AI policy generation @p0", async ({ page, policyList, aiDialog, approver }) => {
    // The AI checks that the title is a real-world policy name and the description is meaningful; a made-up
    // "e2e-..." title is rejected ("Given <name> and policy description are not valid") and the policy is deleted.
    const title = `Access Control Policy ${uniqueName("e2e").slice(-8)}`;
    await policyList.open();
    await (await policyList.openCreateMenu()).ai.click();
    await aiDialog.create({
      title,
      approverName: approver.name,
      description:
        "Defines how access to company systems and data is granted, reviewed and removed. It requires role-based access, multi-factor authentication for all staff, quarterly access reviews and prompt removal of access when someone leaves.",
    });
    const notice = page.getByText(/Policy generation is currently in progress/);
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "Ok", exact: true }).click();
    fs.mkdirSync(path.dirname(PENDING_AI), { recursive: true });
    fs.writeFileSync(PENDING_AI, JSON.stringify({ title, submittedAt: new Date().toISOString() }));
  });

  test("POL-003b the AI policy appears afterwards @p0", async ({ policies, approver, archiveAfter }) => {
    test.skip(!fs.existsSync(PENDING_AI), "no pending AI policy: run POL-003 first");
    const { title } = JSON.parse(fs.readFileSync(PENDING_AI, "utf8")) as { title: string };
    const policy = await policies.waitForPolicy(title, archiveAfter, 10 * 60_000);
    fs.rmSync(PENDING_AI, { force: true });
    expect(policy.policy_versions[0].status).not.toBe("published");
    expect(policy.policy_versions[0].approvers.map((a) => a.approver_id)).toEqual([approver.id]);
  });
});

test.describe("Policy creation validation @policy", () => {
  test("POL-004 the AI form requires every field @p1 @negative", async ({ page, policyList, aiDialog }) => {
    await policyList.open();
    await (await policyList.openCreateMenu()).ai.click();
    await aiDialog.submitButton.click();
    for (const message of ["Policy title is required", "Department is required", "Select at least one workforce assignment", "Select approver", "Description is required"]) {
      await expect.soft(page.locator("p").getByText(message, { exact: true }), message).toBeVisible();
    }
  });
});
