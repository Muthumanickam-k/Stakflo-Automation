import { expect, test } from "../../src/fixtures/tprm";
import { ACCEPTED_TYPES, invalid, MB, sizedTextFile, UPLOAD_LIMIT_BYTES, valid } from "../../src/tprm/fixtureFiles";
import { answerFirstOption, fieldErrors } from "../../src/tprm/helpers";

/**
 * Evidence upload validation (vendor portal API): file type, content-vs-extension, size, URL and title.
 * Backend rules: SafeUploadedFile (type + content + EICAR) and `max:24576` KB in VendorDashboardController.
 * Accepted uploads are also queued for AI validation; their verdicts are covered in tprm-evidence-ai.spec.ts.
 * All tests use the LAST question, never the ones the AI spec uses: AI results are matched to files by question, so
 * late verdicts from these uploads would otherwise land on the AI spec's files (see analysis, finding 19).
 * Every test resets and uses the one anchor assessment; the `anchorAssessment` fixture holds a cross-worker
 * lock, so tests may fail independently without skipping each other.
 */

test.describe("TPRM evidence upload validation @tprm @api @evidence", () => {
  // Accepted uploads are sent to the AI; let it finish before the shared assessment is released, otherwise
  // its late verdicts are applied to the next test's files (AI results are matched by question).
  test.afterEach(async ({ anchorAssessment, vendorPortal }) => {
    test.setTimeout(240_000);
    await vendorPortal.waitForQuiet(anchorAssessment.assessmentId, anchorAssessment.questions[anchorAssessment.questions.length - 1].vendor_assessment_question_bank_id, 150);
  });

  test("TPRM-EV-001 every allowed file type is accepted @p0", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[questions.length - 1];
    await answerFirstOption(vendorPortal, assessmentId, q);
    const bank = q.vendor_assessment_question_bank_id;

    for (const type of ACCEPTED_TYPES) {
      await test.step(`.${type}`, async () => {
        const res = await vendorPortal.uploadEvidence(assessmentId, bank, valid[type](), `E2E ${type}`);
        expect.soft(res.status, `.${type}: ${res.message ?? ""} ${JSON.stringify(fieldErrors(res))}`).toBe(200);
      });
    }

    await test.step("extension check is case-insensitive", async () => {
      const res = await vendorPortal.uploadEvidence(assessmentId, bank, valid.pdf("UPPERCASE.PDF"));
      expect.soft(res.status, `.PDF: ${res.message ?? ""}`).toBe(200);
    });

    await test.step("unicode and special characters in the file name", async () => {
      for (const name of ["证据-évidence-ü.pdf", "my evidence (v1) [final] & more.pdf"]) {
        const res = await vendorPortal.uploadEvidence(assessmentId, bank, valid.pdf(name));
        expect.soft(res.status, `${name}: ${res.message ?? ""}`).toBe(200);
      }
    });

    await test.step("all uploads are listed for the question", async () => {
      expect.soft((await vendorPortal.evidenceDocs(assessmentId, bank)).length).toBe(ACCEPTED_TYPES.length + 3);
    });
  });

  test("TPRM-EV-002 disallowed types and files whose content does not match are rejected @p0 @negative", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[questions.length - 1];
    await answerFirstOption(vendorPortal, assessmentId, q);
    const bank = q.vendor_assessment_question_bank_id;

    for (const row of invalid) {
      await test.step(row.case, async () => {
        const res = await vendorPortal.uploadEvidence(assessmentId, bank, row.file);
        expect.soft(res.status, `${row.case}: accepted with ${res.status}`).toBe(422);
        const message = (fieldErrors(res).file ?? []).join(" ") || res.message || "";
        expect.soft(message, `${row.case}: message`).toMatch(row.message);
      });
    }

    await test.step("nothing was stored", async () => {
      expect((await vendorPortal.evidenceDocs(assessmentId, bank)).length).toBe(0);
    });
  });

  test("TPRM-EV-003 oversized files are refused and normal-sized files are accepted @p0 @edge", async ({ anchorAssessment, vendorPortal }) => {
    test.setTimeout(240_000);
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[questions.length - 1];
    await answerFirstOption(vendorPortal, assessmentId, q);
    const bank = q.vendor_assessment_question_bank_id;

    await test.step("1 byte and 5 MB -> accepted", async () => {
      for (const [name, bytes] of [["one-byte.txt", 1], ["five-mb.txt", 5 * MB]] as const) {
        const res = await vendorPortal.uploadEvidence(assessmentId, bank, sizedTextFile(name, bytes));
        expect.soft(res.status, `${name}: ${res.message ?? ""}`).toBe(200);
      }
    });

    await test.step("24 MB + 1 byte -> refused (HTTP 413 or 422) and says 24 MB", async () => {
      const res = await vendorPortal.uploadEvidence(assessmentId, bank, sizedTextFile("over-limit.txt", UPLOAD_LIMIT_BYTES + 1));
      expect.soft([413, 422], `over limit -> ${res.status} ${res.message ?? ""}`).toContain(res.status);
      expect.soft(`${res.message ?? ""} ${(fieldErrors(res).file ?? []).join(" ")}`).toMatch(/24 ?MB|24576/i);
    });

    await test.step("nothing over the limit was stored", async () => {
      expect.soft((await vendorPortal.evidenceDocs(assessmentId, bank)).length, "only the two accepted files are stored").toBe(2);
    });
  });

  test("TPRM-EV-003b files up to the advertised 24 MB limit are accepted @p1 @edge @suspect", async ({ anchorAssessment, vendorPortal }) => {
    // The UI and backend rule both say 24 MB, but QA's PHP/web-server limits stop uploads at ~10 MB
    // (10.5 MB -> 422, 12 MB and up -> 413). Expected to fail until the limits match.
    test.setTimeout(300_000);
    const { assessmentId, questions } = anchorAssessment;
    await answerFirstOption(vendorPortal, assessmentId, questions[questions.length - 1]);
    const bank = questions[questions.length - 1].vendor_assessment_question_bank_id;

    for (const [label, bytes] of [["12 MB", 12 * MB], ["20 MB", 20 * MB], ["exactly 24 MB", UPLOAD_LIMIT_BYTES]] as const) {
      await test.step(label, async () => {
        const res = await vendorPortal.uploadEvidence(assessmentId, bank, sizedTextFile(`${label.replace(/\W+/g, "-")}.txt`, bytes));
        expect.soft(res.status, `${label}: ${res.status} ${res.message ?? ""}`).toBe(200);
      });
    }
  });

  test("TPRM-EV-004 title, link and 'file or URL' rules @p1 @negative", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const q = questions[questions.length - 1];
    await answerFirstOption(vendorPortal, assessmentId, q);
    const bank = q.vendor_assessment_question_bank_id;
    const post = (multipart: Record<string, any>) =>
      vendorPortal.api.post(`/vendor/assessment/store-assessment-docs/${assessmentId}/${bank}`, undefined, { multipart });

    await test.step("missing title -> 422", async () => {
      const res = await post({ file: valid.pdf() });
      expect.soft(res.status).toBe(422);
      expect.soft(Object.keys(fieldErrors(res))).toContain("title");
    });

    await test.step("title over 255 characters -> 422", async () => {
      const res = await vendorPortal.uploadEvidence(assessmentId, bank, valid.pdf(), "T".repeat(256));
      expect.soft(res.status).toBe(422);
      expect.soft(Object.keys(fieldErrors(res))).toContain("title");
    });

    await test.step("neither file nor URL -> 422", async () => {
      const res = await post({ title: "no evidence" });
      expect.soft(res.status).toBe(422);
      expect.soft(res.message).toBe("Either a file or URL is required.");
    });

    for (const [label, url] of [
      ["text that is not a URL", "not a url"],
      ["javascript: scheme", "javascript:alert(1)"],
      ["ftp: scheme", "ftp://example.com/evidence.pdf"],
      ["URL over 1000 characters", `https://example.com/${"a".repeat(1000)}`],
    ] as const) {
      await test.step(`${label} -> 422`, async () => {
        const res = await vendorPortal.uploadEvidenceUrl(assessmentId, bank, url);
        expect.soft(res.status, `${label}: accepted with ${res.status}`).toBe(422);
        expect.soft(Object.keys(fieldErrors(res)), label).toContain("url");
      });
    }

    await test.step("a valid https link is accepted", async () => {
      const res = await vendorPortal.uploadEvidenceUrl(assessmentId, bank, "https://example.com/evidence.pdf");
      expect.soft(res.status, `valid link: ${res.status} ${res.message ?? ""}`).toBe(200);
    });
  });

  test("TPRM-EV-005 evidence needs an answer first and cannot target unknown assessments or questions @p1 @negative", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const bank = questions[questions.length - 1].vendor_assessment_question_bank_id;
    const unknown = "00000000-0000-4000-8000-000000000000";

    await test.step("no answer yet -> 422", async () => {
      const res = await vendorPortal.uploadEvidence(assessmentId, bank, valid.pdf());
      expect.soft(res.status).toBe(422);
      expect.soft(res.message).toBe("Select an answer before adding evidence.");
    });

    await test.step("unknown assessment -> 404", async () => {
      expect.soft((await vendorPortal.uploadEvidence(unknown, bank, valid.pdf())).status).toBe(404);
    });

    await test.step("unknown question -> 404", async () => {
      await answerFirstOption(vendorPortal, assessmentId, questions[questions.length - 1]);
      expect.soft((await vendorPortal.uploadEvidence(assessmentId, unknown, valid.pdf())).status).toBe(404);
    });

    await test.step("deleting evidence that does not exist is refused", async () => {
      const res = await vendorPortal.deleteEvidence(unknown);
      expect.soft([404, 422], `delete unknown evidence -> ${res.status}`).toContain(res.status);
    });
  });
});
