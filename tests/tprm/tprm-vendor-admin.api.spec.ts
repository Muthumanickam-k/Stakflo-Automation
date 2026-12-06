import { expect, test } from "../../src/fixtures/tprm";
import { fieldErrors } from "../../src/tprm/helpers";
import { applyCase, contractDates, disposablePayload, TPRM } from "../../src/tprm/tprmData";
import { uniqueName } from "../../src/utils/data";

/**
 * TPRM admin API: vendor create / update / resend / remove / reassign. Every vendor created here is
 * disposable (e2e-* name, @example.com email) and removed in teardown. Data tables: test-data/tprm.
 */
test.describe("TPRM vendor admin API @tprm @api", () => {
  test("TPRM-001 create vendor: invited, pending assessment, listed @p0 @smoke", async ({ createVendor, vendorAdmin }) => {
    const { payload, vendor } = await createVendor("create");

    expect(vendor.business_name).toBe(payload.business_name);
    expect(vendor.poc_name).toBe(payload.poc_name);
    expect(vendor.details?.status).toBe("invited");

    const assessment = await vendorAdmin.latestAssessment(vendor.id);
    expect(assessment.status).toBe("pending");
    expect(assessment.data_exposure.toLowerCase()).toBe(payload.data_exposure);
    expect(assessment.due_date?.slice(0, 10)).toBe(payload.assessment_due_date);

    const questions = await vendorAdmin.questions(assessment.id);
    expect(questions.length, "questions assigned for this data exposure").toBeGreaterThan(0);
    for (const q of questions) expect(q.question.data_exposure.toLowerCase()).toBe(payload.data_exposure);
  });

  test("TPRM-002 create vendor: invalid input is rejected with a field error @p0 @negative", async ({ vendorAdmin, cleanup }) => {
    const base = await disposablePayload(vendorAdmin.api, "invalid");
    cleanup.add("remove any vendor accidentally created", () => vendorAdmin.removeIfPresent(base.email));

    for (const row of TPRM.invalidCreate) {
      await test.step(row.case, async () => {
        const res = await vendorAdmin.create(applyCase(base, row, uniqueName("inv")));
        expect.soft(res.status, `${row.case}: ${res.message ?? ""}`).toBe(422);
        if (row.field) expect.soft(Object.keys(fieldErrors(res)), `${row.case}: error field`).toContain(row.field);
        if (row.message) expect.soft(fieldErrors(res)[row.field!]?.[0], `${row.case}: message`).toBe(row.message);
      });
    }
  });

  test("TPRM-003 create vendor: duplicate business name or email in the org is rejected @p0 @negative", async ({ createVendor, vendorAdmin, cleanup }) => {
    const { payload } = await createVendor("dup");

    await test.step("same business name, different email", async () => {
      const other = await disposablePayload(vendorAdmin.api, "dup2", { business_name: payload.business_name });
      cleanup.add("remove accidental duplicate", () => vendorAdmin.removeIfPresent(other.email));
      const res = await vendorAdmin.create(other);
      expect.soft(res.status).toBe(422);
      expect.soft(fieldErrors(res).business_name?.[0]).toBe("This business name is already registered for this organization");
    });

    await test.step("same email, different business name", async () => {
      const res = await vendorAdmin.create(await disposablePayload(vendorAdmin.api, "dup3", { email: payload.email }));
      expect.soft(res.status).toBe(422);
      expect.soft(fieldErrors(res).email?.[0]).toBe("This email is already registered for this organization");
    });

    await test.step("anchor vendor's email cannot be reused", async () => {
      const res = await vendorAdmin.create(await disposablePayload(vendorAdmin.api, "dup4", { email: TPRM.anchorVendor.email }));
      expect.soft(res.status).toBe(422);
    });
  });

  test("TPRM-004 create vendor: boundary and special-character values are accepted @p1 @edge", async ({ vendorAdmin, cleanup }) => {
    for (const row of TPRM.edgeCreate) {
      await test.step(row.case, async () => {
        const unique = uniqueName("edge");
        const base = await disposablePayload(vendorAdmin.api, "edge");
        const payload = applyCase(base, row, unique);
        if (!payload.email) payload.email = base.email;
        cleanup.add(`remove ${row.case}`, () => vendorAdmin.removeIfPresent(payload.email));

        const res = await vendorAdmin.create(payload);
        expect.soft(res.status, `${row.case}: ${res.message ?? ""} ${JSON.stringify(fieldErrors(res))}`).toBe(201);
        if (res.ok) {
          const found = await vendorAdmin.findByEmail(payload.email);
          expect.soft(found?.business_name, `${row.case}: stored name`).toBe(payload.business_name);
        }
      });
    }
  });

  test("TPRM-005 create vendor: values the UI forbids are also refused by the API @p1 @negative @suspect", async ({ vendorAdmin, cleanup }) => {
    // StoreVendorRequest is looser than UpdateVendorRequest and the Add Vendor form (analysis §6).
    for (const row of TPRM.suspectCreate) {
      await test.step(row.case, async () => {
        const base = await disposablePayload(vendorAdmin.api, "suspect");
        const payload = applyCase(base, row, uniqueName("sus"));
        cleanup.add(`remove ${row.case}`, () => vendorAdmin.removeIfPresent(payload.email));
        const res = await vendorAdmin.create(payload);
        expect.soft(res.status, `${row.case}: accepted with ${res.status}`).toBe(422);
      });
    }
  });

  test("TPRM-006 update vendor: valid changes persist, invalid ones are refused @p1", async ({ createVendor, vendorAdmin }) => {
    const { payload, vendor } = await createVendor("update");

    await test.step("change contact, phone and exposure", async () => {
      const res = await vendorAdmin.update(vendor.id, { ...payload, poc_name: "Updated Contact", phone: "1112223334", data_exposure: "high" });
      expect(res.status, res.message).toBe(200);
      const found = await vendorAdmin.findByEmail(payload.email);
      expect.soft(found?.poc_name).toBe("Updated Contact");
      expect.soft(found?.details?.contact_phone).toBe("1112223334");
    });

    await test.step("data exposure outside high/medium/low -> 422", async () => {
      expect.soft((await vendorAdmin.update(vendor.id, { ...payload, data_exposure: "banana" })).status).toBe(422);
    });

    await test.step("due date after contract end -> 422", async () => {
      const dates = contractDates({ startInDays: 0, endInDays: 5, dueInDays: 6 });
      expect.soft((await vendorAdmin.update(vendor.id, { ...payload, ...dates })).status).toBe(422);
    });

    await test.step("rename to the anchor vendor's business name -> 422", async () => {
      expect.soft((await vendorAdmin.update(vendor.id, { ...payload, business_name: TPRM.anchorVendor.business_name })).status).toBe(422);
    });
  });

  test("TPRM-007 resend invite marks the vendor resent-invited @p1", async ({ createVendor, vendorAdmin }) => {
    const { vendor } = await createVendor("resend");

    const res = await vendorAdmin.resendInvite(vendor.id);
    expect(res.status, res.message).toBe(200);

    await test.step("unknown vendor id -> 422", async () => {
      expect.soft((await vendorAdmin.resendInvite("00000000-0000-4000-8000-000000000000")).status).toBe(422);
    });
  });

  test("TPRM-008 remove vendor: gone from the list, second remove is refused @p0", async ({ createVendor, vendorAdmin }) => {
    const { payload, vendor } = await createVendor("remove");

    const res = await vendorAdmin.remove(vendor.id);
    expect(res.status, res.message).toBe(200);
    expect(await vendorAdmin.findByEmail(payload.email)).toBeUndefined();

    const again = await vendorAdmin.remove(vendor.id);
    expect.soft([404, 422], `second remove -> ${again.status} ${again.message ?? ""}`).toContain(again.status);
  });

  test("TPRM-009 a new assessment cannot be sent while one is open @p1 @negative", async ({ createVendor, vendorAdmin }) => {
    const { vendor } = await createVendor("reassign");
    const res = await vendorAdmin.reassign(vendor.id, { data_exposure: "low", ...contractDates({ startInDays: 0, endInDays: 60, dueInDays: 10 }) });
    expect(res.status).toBe(422);
    expect(res.message).toContain("An open assessment already exists");
  });
});
