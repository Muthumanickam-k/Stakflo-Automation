import { expect, test } from "../../src/fixtures/risk";
import type { TreatmentType } from "../../src/risk/RiskApi";

const BLOCKED_AVOID = /Avoid cannot be combined/i;
const BLOCKED_SAME = /two current \w+ plans/i;

/** [first plan, second plan on the same finding, allowed, message when refused] */
const PAIRS: [TreatmentType, TreatmentType, boolean, RegExp?][] = [
  ["mitigate", "transfer", true],
  ["transfer", "mitigate", true],
  ["accept", "transfer", true],
  ["transfer", "accept", true],
  ["mitigate", "accept", true],
  ["accept", "mitigate", true],
  ["avoid", "mitigate", false, BLOCKED_AVOID],
  ["mitigate", "avoid", false, BLOCKED_AVOID],
  ["avoid", "accept", false, BLOCKED_AVOID],
  ["accept", "avoid", false, BLOCKED_AVOID],
  ["avoid", "transfer", false, BLOCKED_AVOID],
  ["transfer", "avoid", false, BLOCKED_AVOID],
  ["avoid", "avoid", false, BLOCKED_AVOID],
  ["accept", "accept", false, BLOCKED_SAME],
  ["mitigate", "mitigate", false, BLOCKED_SAME],
  ["transfer", "transfer", false, BLOCKED_SAME],
];

/** Which treatments one finding may carry together. Checked through the API: plans are created from the risk detail page, and the rule is the same for every entry. */
test.describe("Risk treatment combinations @risk @api", () => {
  test("RISK-020 treatment combinations on one finding follow the allowed matrix @p0", async ({ risk, risks }) => {
    test.setTimeout(240_000);
    expect((await risks.setOwner(risk.id, await risks.myId())).ok, "the risk needs an owner before a plan").toBe(true);

    for (const [first, second, allowed, message] of PAIRS) {
      await test.step(`${first} then ${second}: ${allowed ? "allowed" : "refused"}`, async () => {
        const finding = await risks.addFinding(risk.id, `${first} + ${second}`);
        const one = await risks.createPlan(risk.id, first, [finding]);
        expect(one.status, `first plan (${first}) must be created: ${one.message}`).toBeLessThan(300);

        const two = await risks.createPlan(risk.id, second, [finding]);
        if (allowed) {
          expect.soft(two.status, `${second} after ${first}: ${two.message}`).toBeLessThan(300);
        } else {
          expect.soft(two.status, `${second} after ${first} should be refused`).toBe(422);
          expect.soft(two.message ?? "", `${second} after ${first}`).toMatch(message!);
        }
      });
    }
  });

  test("RISK-021 a plan needs an owner, findings, and expiry/justification where required @p1 @negative", async ({ risk, risks }) => {
    const finding = await risks.addFinding(risk.id);
    const noOwner = await risks.createPlan(risk.id, "mitigate", [finding]);
    expect(noOwner.status).toBe(422);
    expect(noOwner.message).toMatch(/owner/i);

    expect((await risks.setOwner(risk.id, await risks.myId())).ok).toBe(true);
    const plans = `/risk-register/${risk.id}/plans`;
    const base = { scope_type: "findings", finding_ids: [finding] };
    const noFindings = await risks.api.post(plans, { treatment_type: "mitigate", scope_type: "findings", finding_ids: [] });
    expect.soft(noFindings.status, noFindings.message).toBe(422);
    const noJustification = await risks.api.post(plans, { ...base, treatment_type: "accept", expires_at: "2099-01-01" });
    expect.soft(noJustification.status, noJustification.message).toBe(422);
    const pastExpiry = await risks.api.post(plans, { ...base, treatment_type: "accept", justification: "x", expires_at: "2020-01-01" });
    expect.soft(pastExpiry.status, pastExpiry.message).toBe(422);
    const badType = await risks.api.post(plans, { ...base, treatment_type: "ignore" });
    expect.soft(badType.status).toBe(422);
  });
});
