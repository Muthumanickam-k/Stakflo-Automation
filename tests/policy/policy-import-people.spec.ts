import { expect, test } from "../../src/fixtures/policy";
import { uniqueName } from "../../src/utils/data";
import { DOC_PERSON } from "../../src/policy/policyDoc";
import type { ApprovalStyle } from "../../src/policy/policyFiles";

/**
 * The import dialog has no owner or approver field: the policy engine reads both from the uploaded file
 * (owner from "Policy Owner", approvers from the "Review and Approval" section). They must reach the policy,
 * show in the details header, and a file without them must raise the "unmatched" notification.
 */
const FORMATS = ["pdf", "docx"] as const;
const STYLES: ApprovalStyle[] = ["table", "text"];

test.describe("Policy import: owner and approver from the file @policy @slow", () => {
  test.describe.configure({ timeout: 12 * 60_000 });

  for (const format of FORMATS) {
    for (const approval of STYLES) {
      test(`POL-040 ${format}, approver as ${approval}: owner and approver reach the policy @p0`, async ({
        importPolicy,
        policies,
        policyDetails,
        approver,
      }) => {
        const policy = await importPolicy(uniqueName("policy"), { format, approval, owner: approver.name, approver: approver.name });
        const version = (await policies.get(policy.id)).policy_versions[0];

        expect.soft(version.approvers.map((a) => a.approver_id), "approver taken from the file").toEqual([approver.id]);
        expect.soft((version.owner_name ?? "").toLowerCase(), "owner taken from the file").toBe(approver.name.toLowerCase());

        await policyDetails.open(policy.id);
        await expect.soft(policyDetails.headerFact("Approvers"), "details header: Approvers").toContainText(approver.name);
        await expect.soft(policyDetails.headerFact("Owner"), "details header: Owner").toContainText(approver.name);
      });
    }
  }

  // Legacy Word: the server first converts .doc to .docx, a step the other formats never use.
  test("POL-042 doc: owner and approver reach the policy after the .doc conversion @p1", async ({ importPolicy, policies, policyDetails, approver }) => {
    test.skip(approver.name.toLowerCase() !== DOC_PERSON.toLowerCase(),`the sample .doc names ${DOC_PERSON}, but the signed-in user is not`);
    const policy = await importPolicy(uniqueName("policy"), { format: "doc", owner: DOC_PERSON, approver: DOC_PERSON });
    const version = (await policies.get(policy.id)).policy_versions[0];
    expect.soft(version.approvers.map((a) => a.approver_id), "approver taken from the file").toEqual([approver.id]);
    expect.soft((version.owner_name ?? "").toLowerCase(), "owner taken from the file").toBe(DOC_PERSON.toLowerCase());
    await policyDetails.open(policy.id);
    await expect.soft(policyDetails.headerFact("Approvers"), "details header: Approvers").toContainText(DOC_PERSON);
    await expect.soft(policyDetails.headerFact("Owner"), "details header: Owner").toContainText(DOC_PERSON);
  });

  test("POL-043 doc: a file with no owner and no approver raises the unmatched notification @p1 @negative", async ({ importPolicy, policies }) => {
    const policy = await importPolicy(uniqueName("policy"), { format: "doc" });
    const message = await policies.waitForNotification(policy.title);
    expect.soft(message, "owner").toContain("Missing Owner: No matching user was found for the policy owner.");
    expect.soft(message, "approver").toContain("Unmatched Approver: No matching user was found.");
  });

  for (const format of FORMATS) {
    test(`POL-041 ${format}: a file with no owner and no approver raises the unmatched notification @p0 @negative`, async ({
      importPolicy,
      policies,
      policyDetails,
    }) => {
      const policy = await importPolicy(uniqueName("policy"), { format });
      const message = await policies.waitForNotification(policy.title);
      expect.soft(message, "owner").toContain("Missing Owner: No matching user was found for the policy owner.");
      expect.soft(message, "approver").toContain("Unmatched Approver: No matching user was found.");

      const version = (await policies.get(policy.id)).policy_versions[0];
      expect.soft(version.approvers, "no approver assigned").toHaveLength(0);

      await policyDetails.open(policy.id);
      await expect.soft(policyDetails.headerFact("Owner"), "details header: Owner").toContainText("N/A");
      await expect.soft(policyDetails.headerFact("Approvers"), "details header: Approvers").toContainText("N/A");
    });
  }
});
