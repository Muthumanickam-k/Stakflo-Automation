import { expect, test } from "../../src/fixtures/tprm";
import { MB, sizedPdf, valid, type UploadFile } from "../../src/tprm/fixtureFiles";
import { fieldErrors } from "../../src/tprm/helpers";
import { buildPayload, TPRM } from "../../src/tprm/tprmData";
import type { VendorPortalApi } from "../../src/tprm/VendorApi";

/**
 * Vendor-portal form validation through the API.
 *
 * Select Provider ("AI pre-fill") -> POST /vendor/llm-process/process
 *   Rules (VendorLlmProcessController::processValidationRules): selectedPages required, trustcenter_url `url`,
 *   certificates.*.{framework,certification_date,issued_by} required, documents pdf/doc/docx <= 24 MB (+ content check),
 *   policy_documents max 10.
 *   SAFETY: every request below fails validation, so the AI process is never started. A final check confirms the
 *   assessment was left alone. Valid submissions are covered in the UI spec with the endpoint mocked.
 *   KNOWN ISSUE: the controller wraps validate() in try/catch, so validation failures come back as HTTP 500
 *   "Failed to process LLM request: <message>" with no per-field errors (TPRM-WZ-003 asserts the proper 422).
 *
 * Profile -> POST /vendor/profile-update (VendorController::profileUpdate).
 */
const PAGES = JSON.stringify(["trustcenter", "compliance", "policy"]);
const cert = (over: Record<string, string | UploadFile> = {}) => ({
  "certificates[0][framework]": "ISO 27001",
  "certificates[0][certification_date]": "2025-01-15",
  "certificates[0][issued_by]": "BSI",
  ...over,
});
const policy = (files: UploadFile[]) => Object.fromEntries(files.map((f, i) => [`policy_documents[${i}]`, f])) as Record<string, UploadFile>;
const file = (name: string, mimeType: string, content: string | Buffer): UploadFile => ({ name, mimeType, buffer: Buffer.from(content) });

interface Case {
  name: string;
  fields: Record<string, string | UploadFile>;
  /** Laravel error key the request should be refused on. */
  field: string;
  /** Text of the rule, as it appears in the refusal message. */
  message: RegExp;
}

const CERT_FILE_MESSAGE = /must be a file of type/i;
const CASES: Case[] = [
  { name: "selectedPages missing", fields: { trustcenter_url: "https://example.com" }, field: "selectedPages", message: /selected pages field is required/i },
  { name: "trust center: text that is not a URL", fields: { selectedPages: PAGES, trustcenter_url: "not a url" }, field: "trustcenter_url", message: /valid URL/i },
  { name: "trust center: no scheme", fields: { selectedPages: PAGES, trustcenter_url: "example.com" }, field: "trustcenter_url", message: /valid URL/i },
  { name: "trust center: spaces in host", fields: { selectedPages: PAGES, trustcenter_url: "https://sd d.com" }, field: "trustcenter_url", message: /valid URL/i },
  { name: "certificate: framework missing", fields: { selectedPages: PAGES, ...cert({ "certificates[0][framework]": "" }) }, field: "certificates.0.framework", message: /framework field is required/i },
  { name: "certificate: date is not a date", fields: { selectedPages: PAGES, ...cert({ "certificates[0][certification_date]": "not-a-date" }) }, field: "certificates.0.certification_date", message: /valid date/i },
  { name: "certificate: date missing", fields: { selectedPages: PAGES, ...cert({ "certificates[0][certification_date]": "" }) }, field: "certificates.0.certification_date", message: /certification_date field is required/i },
  { name: "certificate: issued_by missing", fields: { selectedPages: PAGES, ...cert({ "certificates[0][issued_by]": "" }) }, field: "certificates.0.issued_by", message: /issued_by field is required/i },
  { name: "certificate document: .exe", fields: { selectedPages: PAGES, ...cert({ "certificates[0][document][0]": file("cert.exe", "application/x-msdownload", "MZ") }) }, field: "certificates.0.document.0", message: CERT_FILE_MESSAGE },
  { name: "certificate document: .txt", fields: { selectedPages: PAGES, ...cert({ "certificates[0][document][0]": valid.txt("cert.txt") }) }, field: "certificates.0.document.0", message: CERT_FILE_MESSAGE },
  { name: "certificate document: .pdf that is really text", fields: { selectedPages: PAGES, ...cert({ "certificates[0][document][0]": file("cert.pdf", "application/pdf", "not a pdf") }) }, field: "certificates.0.document.0", message: CERT_FILE_MESSAGE },
  { name: "certificate document: .png image", fields: { selectedPages: PAGES, ...cert({ "certificates[0][document][0]": valid.png("cert.png") }) }, field: "certificates.0.document.0", message: CERT_FILE_MESSAGE },
  { name: "policy document: .exe", fields: { selectedPages: PAGES, ...policy([file("policy.exe", "application/x-msdownload", "MZ")]) }, field: "policy_documents.0", message: CERT_FILE_MESSAGE },
  { name: "policy document: .txt", fields: { selectedPages: PAGES, ...policy([valid.txt("policy.txt")]) }, field: "policy_documents.0", message: CERT_FILE_MESSAGE },
  { name: "eleven policy documents (limit is 10)", fields: { selectedPages: PAGES, ...policy(Array.from({ length: 11 }, (_, i) => valid.pdf(`policy-${i + 1}.pdf`))) }, field: "policy_documents", message: /more than 10 items/i },
];

/** Asserts nothing started the AI process: the anchor assessment's page and status are unchanged. */
async function expectAssessmentUntouched(
  vendorAdmin: { assessments: (id: string) => Promise<{ id: string; page?: string; status: string }[]> },
  vendorId: string,
  assessmentId: string,
  before: { page?: string; status: string },
) {
  const after = (await vendorAdmin.assessments(vendorId)).find((a) => a.id === assessmentId)!;
  expect(after.page, "a refused request must not start the AI process").toBe(before.page);
  expect(after.status).toBe(before.status);
}

const send = (portal: VendorPortalApi, c: Case) => portal.llmProcess(c.fields);

test.describe("TPRM Select Provider validation (API) @tprm @api @forms", () => {
  test("TPRM-WZ-001 invalid trust center, certificate and policy input is refused with the right reason @p0 @negative", async ({ anchorAssessment, vendorPortal, vendorAdmin }) => {
    const { assessmentId, anchor } = anchorAssessment;
    const before = (await vendorAdmin.assessments(anchor.vendor.id)).find((a) => a.id === assessmentId)!;

    for (const c of CASES) {
      await test.step(c.name, async () => {
        const res = await send(vendorPortal, c);
        expect.soft(res.ok, `${c.name}: accepted with ${res.status}`).toBe(false);
        expect.soft(res.status, `${c.name}: must be a client/validation error, not a success`).toBeGreaterThanOrEqual(400);
        expect.soft(res.message ?? "", `${c.name}: reason`).toMatch(c.message);
      });
    }

    await expectAssessmentUntouched(vendorAdmin, anchor.vendor.id, assessmentId, before);
  });

  test("TPRM-WZ-002 oversized policy and certificate documents are refused @p0 @edge", async ({ anchorAssessment, vendorPortal, vendorAdmin }) => {
    test.setTimeout(180_000);
    const { assessmentId, anchor } = anchorAssessment;
    const before = (await vendorAdmin.assessments(anchor.vendor.id)).find((a) => a.id === assessmentId)!;

    await test.step("policy document over 24 MB (413 or 422)", async () => {
      const res = await vendorPortal.llmProcess({ selectedPages: PAGES, ...policy([sizedPdf("huge-policy.pdf", 24 * MB + 1)]) });
      expect.soft([413, 422, 500], `policy over limit -> ${res.status}`).toContain(res.status);
      expect.soft(res.ok).toBe(false);
    });

    await test.step("certificate document over 24 MB (413 or 422)", async () => {
      const res = await vendorPortal.llmProcess({ selectedPages: PAGES, ...cert({ "certificates[0][document][0]": sizedPdf("huge-cert.pdf", 24 * MB + 1) }) });
      expect.soft([413, 422, 500], `certificate over limit -> ${res.status}`).toContain(res.status);
      expect.soft(res.ok).toBe(false);
    });

    await expectAssessmentUntouched(vendorAdmin, anchor.vendor.id, assessmentId, before);
  });

  test("TPRM-WZ-003 validation failures return HTTP 422 with per-field errors @p1 @negative @suspect", async ({ anchorAssessment, vendorPortal, vendorAdmin }) => {
    // VendorLlmProcessController::process() catches the ValidationException and answers 500 with a flat message,
    // so the portal cannot highlight the failing field. Expected to fail until validation is moved out of the try block.
    const { assessmentId, anchor } = anchorAssessment;
    const before = (await vendorAdmin.assessments(anchor.vendor.id)).find((a) => a.id === assessmentId)!;

    for (const c of CASES) {
      await test.step(c.name, async () => {
        const res = await send(vendorPortal, c);
        expect.soft(res.status, `${c.name}: HTTP ${res.status} ${res.message ?? ""}`).toBe(422);
        expect.soft(Object.keys(fieldErrors(res)), `${c.name}: error field`).toContain(c.field);
      });
    }

    await expectAssessmentUntouched(vendorAdmin, anchor.vendor.id, assessmentId, before);
  });
});

/** Current profile as the profile-update payload. */
async function profilePayload(portal: VendorPortalApi) {
  const base = await buildPayload(portal.api, TPRM.anchorVendor);
  return {
    business_name: base.business_name,
    poc_name: base.poc_name,
    category_id: base.category_id,
    sub_category_id: base.sub_category_id,
    email: base.email,
    website_url: base.website_url,
    address: base.address,
    country: base.country,
    country_by: base.country_by,
    phone: base.phone,
  };
}

test.describe("TPRM vendor profile validation (API) @tprm @api @forms", () => {
  test("TPRM-PF-001 profile fields are validated @p1 @negative", async ({ anchor, vendorPortal }) => {
    const payload = await profilePayload(vendorPortal);
    expect(anchor.vendor.id).toBeTruthy();

    const cases: { name: string; set: Record<string, string>; field: string }[] = [
      { name: "business name empty", set: { business_name: "" }, field: "business_name" },
      { name: "business name over 255 characters", set: { business_name: "B".repeat(256) }, field: "business_name" },
      { name: "contact name empty", set: { poc_name: "" }, field: "poc_name" },
      { name: "contact name shorter than 3", set: { poc_name: "Ab" }, field: "poc_name" },
      { name: "contact name over 255 characters", set: { poc_name: "N".repeat(256) }, field: "poc_name" },
      { name: "category missing", set: { category_id: "" }, field: "category_id" },
      { name: "sub-category missing", set: { sub_category_id: "" }, field: "sub_category_id" },
      { name: "email empty", set: { email: "" }, field: "email" },
      { name: "email without @", set: { email: "not-an-email" }, field: "email" },
      { name: "email over 255 characters", set: { email: `${"e".repeat(250)}@example.com` }, field: "email" },
      { name: "website over 255 characters", set: { website_url: `https://example.com/${"w".repeat(250)}` }, field: "website_url" },
      { name: "phone shorter than 7 digits", set: { phone: "123456" }, field: "phone" },
      { name: "phone longer than 15 digits", set: { phone: "1234567890123456" }, field: "phone" },
      { name: "phone with letters", set: { phone: "abcdefgh" }, field: "phone" },
      { name: "phone with a leading +", set: { phone: "+9876543210" }, field: "phone" },
    ];

    for (const c of cases) {
      await test.step(c.name, async () => {
        const res = await vendorPortal.updateProfile({ ...payload, ...c.set });
        expect.soft(res.status, `${c.name}: accepted with ${res.status} ${res.message ?? ""}`).toBe(422);
        expect.soft(Object.keys(fieldErrors(res)), `${c.name}: error field`).toContain(c.field);
      });
    }
  });

  test("TPRM-PF-002 a profile change persists and boundary phone lengths are accepted @p1", async ({ anchor, vendorPortal }) => {
    const payload = await profilePayload(vendorPortal);
    expect(anchor.vendor.id).toBeTruthy();

    try {
      await test.step("change the phone number", async () => {
        const res = await vendorPortal.updateProfile({ ...payload, phone: "1122334455" });
        expect.soft(res.status, `${res.message ?? ""} ${JSON.stringify(fieldErrors(res))}`).toBe(200);
        expect.soft(JSON.stringify((await vendorPortal.profile()).body)).toContain("1122334455");
      });

      await test.step("boundary phone lengths (7 and 15 digits) are accepted", async () => {
        for (const phone of ["1234567", "123456789012345"]) {
          const res = await vendorPortal.updateProfile({ ...payload, phone });
          expect.soft(res.status, `${phone.length} digits: ${res.message ?? ""}`).toBe(200);
        }
      });
    } finally {
      await vendorPortal.updateProfile(payload); // restore the anchor vendor's data
    }
  });

  test("TPRM-PF-003 a vendor cannot take another vendor's business name or email @p0 @negative", async ({ anchor, vendorPortal, vendorAdmin, createVendor }) => {
    const other = await createVendor("profile-dup");
    const payload = await profilePayload(vendorPortal);
    expect(anchor.vendor.id).toBeTruthy();

    await test.step("business name already used in the organization -> 422", async () => {
      const res = await vendorPortal.updateProfile({ ...payload, business_name: other.payload.business_name });
      expect.soft(res.status, `${res.status} ${res.message ?? ""}`).toBe(422);
      expect.soft(Object.keys(fieldErrors(res))).toContain("business_name");
    });

    await test.step("another vendor's email is refused (404 or 422), and that vendor is unchanged", async () => {
      const res = await vendorPortal.updateProfile({ ...payload, email: other.payload.email, poc_name: "Hijacked Contact" });
      expect.soft([404, 422], `${res.status} ${res.message ?? ""}`).toContain(res.status);
      const stored = await vendorAdmin.findByEmail(other.payload.email);
      expect.soft(stored?.poc_name, "the other vendor's record must not be overwritten").toBe(other.payload.poc_name);
    });
  });
});
