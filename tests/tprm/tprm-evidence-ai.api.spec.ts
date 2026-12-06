import * as fs from "node:fs";
import * as path from "node:path";
import { expect, test } from "../../src/fixtures/tprm";
import { valid } from "../../src/tprm/fixtureFiles";
import { answerWith } from "../../src/tprm/helpers";
import { TPRM_DIR } from "../../src/tprm/tprmData";
import { VendorPortalApi, type AssessmentQuestion, type EvidenceDoc } from "../../src/tprm/VendorApi";

/**
 * AI evidence validation. Uploaded evidence goes to the vendor-llm service (stakflo-cortex
 * /submit-evidence), which judges whether it supports the vendor's answer and reports back through a
 * webhook: llm_status "processing" -> "accepted" | "rejected" | "error".
 * Rules live in stakflo-cortex/app/prompts/vendor_evidence_validation.yml: paraphrase is fine;
 * contradiction, irrelevance, plans-only and unreadable evidence are not.
 * Real LLM calls (slow, tiny cost): skip with TPRM_AI_TESTS=false.
 */
interface QuestionCase {
  match: string;
  answer: string;
  evidence: { supports: string; paraphrase: string; contradicts: string; irrelevant: string; planned: string };
}
const DATA = JSON.parse(fs.readFileSync(path.join(TPRM_DIR, "evidence-ai.json"), "utf8")) as {
  questions: QuestionCase[];
  unreadable: { blank: string; gibberish: string };
  verdictTimeoutSeconds: number;
};

test.beforeEach(() => {
  test.skip(process.env.TPRM_AI_TESTS === "false", "TPRM_AI_TESTS=false: skipping real AI evidence validation.");
  test.setTimeout(8 * 60_000);
});

const find = (questions: AssessmentQuestion[], c: QuestionCase) => questions.find((q) => q.question.question.startsWith(c.match));

/**
 * Uploads each text as its own evidence file and returns the AI verdict per label.
 * One file at a time by default: concurrent uploads to one question currently share a verdict (TPRM-AI-006),
 * which would make these checks meaningless. Pass { concurrent: true } to reproduce that.
 */
async function judge(portal: VendorPortalApi, assessmentId: string, bankId: string, texts: Record<string, string>, opts: { concurrent?: boolean } = {}) {
  const ids: Record<string, string> = {};
  const docs: Record<string, EvidenceDoc> = {};
  usedBanks.set(bankId, assessmentId);
  for (const [label, text] of Object.entries(texts)) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const res = await portal.uploadEvidence(assessmentId, bankId, valid.txt(`${label}.txt`, text), `AI ${label}`);
      expect(res.status, `upload ${label}: ${res.message}`).toBe(200);
      ids[label] = VendorPortalApi.evidenceIdOf(res);
      if (opts.concurrent) break;
      Object.assign(docs, await portal.waitForVerdicts(assessmentId, bankId, [ids[label]], DATA.verdictTimeoutSeconds));
      if (!isServiceError(docs[ids[label]])) break;
      test.info().annotations.push({ type: "ai-service-retry", description: `${label}: ${docs[ids[label]]?.llm_message}` });
    }
  }
  if (opts.concurrent) Object.assign(docs, await portal.waitForVerdicts(assessmentId, bankId, Object.values(ids), DATA.verdictTimeoutSeconds));
  const byLabel = Object.fromEntries(Object.entries(ids).map(([label, id]) => [label, docs[id]])) as Record<string, EvidenceDoc>;
  // Keep the AI's reasoning in the report: it is the evidence that the verdicts are real.
  for (const [label, d] of Object.entries(byLabel)) test.info().annotations.push({ type: `verdict:${label}`, description: `${d?.llm_status ?? "missing"} - ${d?.llm_message ?? ""}` });
  return byLabel;
}

/** The AI service itself failed (not a judgement about the evidence): worth one more try. */
const isServiceError = (d?: EvidenceDoc) => /could not be (checked|completed)|RuntimeError|TimeoutError|service is available/i.test(d?.llm_message ?? "");
const usedBanks = new Map<string, string>();

test.afterEach(async ({ vendorPortal }) => {
  test.setTimeout(240_000);
  for (const [bank, assessmentId] of usedBanks) await vendorPortal.waitForQuiet(assessmentId, bank, 120);
  usedBanks.clear();
});

const verdictLine = (label: string, d: EvidenceDoc | undefined) => `${label}: ${d?.llm_status ?? "missing"} ${d?.llm_message ? `(${d.llm_message.slice(0, 140)})` : ""}`;

test.describe("TPRM AI evidence validation @tprm @ai @evidence", () => {
  for (const c of DATA.questions) {
    test(`TPRM-AI-001 correct evidence is accepted: "${c.match}" @p0`, async ({ anchorAssessment, vendorPortal }) => {
      const { assessmentId, questions } = anchorAssessment;
      const q = find(questions, c);
      test.skip(!q, `question "${c.match}" is not in the anchor assessment`);
      await answerWith(vendorPortal, assessmentId, q!, c.answer);

      const verdicts = await judge(vendorPortal, assessmentId, q!.vendor_assessment_question_bank_id, {
        supports: c.evidence.supports,
        paraphrase: c.evidence.paraphrase,
      });

      expect.soft(verdicts.supports?.llm_status, verdictLine("supports", verdicts.supports)).toBe("accepted");
      // Paraphrased wording must also count as support (prompt rule 1).
      expect.soft(verdicts.paraphrase?.llm_status, verdictLine("paraphrase", verdicts.paraphrase)).toBe("accepted");
    });

    test(`TPRM-AI-002 evidence that contradicts, ignores or only plans the answer is rejected: "${c.match}" @p0 @negative`, async ({ anchorAssessment, vendorPortal }) => {
      const { assessmentId, questions } = anchorAssessment;
      const q = find(questions, c);
      test.skip(!q, `question "${c.match}" is not in the anchor assessment`);
      await answerWith(vendorPortal, assessmentId, q!, c.answer);

      const verdicts = await judge(vendorPortal, assessmentId, q!.vendor_assessment_question_bank_id, {
        contradicts: c.evidence.contradicts,
        irrelevant: c.evidence.irrelevant,
        planned: c.evidence.planned,
      });

      for (const label of ["contradicts", "irrelevant", "planned"] as const) {
        expect.soft(verdicts[label]?.llm_status, verdictLine(label, verdicts[label])).toBe("rejected");
        expect.soft((verdicts[label]?.llm_message ?? "").trim().length, `${label}: rejection gives a reason`).toBeGreaterThan(0);
      }
    });

    test(`TPRM-AI-003 evidence is judged against the vendor's own answer, not just the question: "${c.match}" @p1 @negative`, async ({ anchorAssessment, vendorPortal }) => {
      const { assessmentId, questions } = anchorAssessment;
      const q = find(questions, c);
      test.skip(!q, `question "${c.match}" is not in the anchor assessment`);
      const opposite = Object.keys(q!.question.weightage ?? {}).find((o) => o !== c.answer && o.toLowerCase() !== "na");
      test.skip(!opposite, "no opposite answer option");
      // The vendor answers the opposite of what the document says: the same text must no longer be accepted.
      await answerWith(vendorPortal, assessmentId, q!, opposite!);

      const verdicts = await judge(vendorPortal, assessmentId, q!.vendor_assessment_question_bank_id, { supports_other_answer: c.evidence.supports });
      expect.soft(verdicts.supports_other_answer?.llm_status, verdictLine("supports_other_answer", verdicts.supports_other_answer)).toBe("rejected");
    });
  }

  test("TPRM-AI-004 unreadable evidence cannot be accepted @p1 @negative", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const c = DATA.questions[0];
    const q = find(questions, c) ?? questions[0];
    await answerWith(vendorPortal, assessmentId, q, c.answer in (q.question.weightage ?? {}) ? c.answer : Object.keys(q.question.weightage ?? {})[0]);
    const bank = q.vendor_assessment_question_bank_id;

    const verdicts = await judge(vendorPortal, assessmentId, bank, { blank: DATA.unreadable.blank, gibberish: DATA.unreadable.gibberish });

    expect.soft(["rejected", "error"], verdictLine("blank", verdicts.blank)).toContain(verdicts.blank?.llm_status);
    expect.soft(["rejected", "error"], verdictLine("gibberish", verdicts.gibberish)).toContain(verdicts.gibberish?.llm_status);
  });

  test("TPRM-AI-006 several files uploaded together each get their own verdict @p0 @suspect", async ({ anchorAssessment, vendorPortal }) => {
    // When the AI result carries no evidence_id the webhook updates every "processing" file of the question
    // with the same verdict (VendorDashboardController::resolveWebhookVendorEvidences). A good file uploaded
    // next to a bad one can then be rejected, or the bad one accepted.
    const { assessmentId, questions } = anchorAssessment;
    const c = DATA.questions[0];
    const q = find(questions, c);
    test.skip(!q, `question "${c.match}" is not in the anchor assessment`);
    await answerWith(vendorPortal, assessmentId, q!, c.answer);

    const verdicts = await judge(
      vendorPortal,
      assessmentId,
      q!.vendor_assessment_question_bank_id,
      { good: c.evidence.supports, bad: c.evidence.irrelevant },
      { concurrent: true },
    );

    expect.soft(verdicts.good?.llm_status, verdictLine("good (supports the answer)", verdicts.good)).toBe("accepted");
    expect.soft(verdicts.bad?.llm_status, verdictLine("bad (unrelated)", verdicts.bad)).toBe("rejected");
  });

  test("TPRM-AI-007 an unreachable evidence link ends in a verdict instead of staying 'processing' @p1 @negative @suspect", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const c = DATA.questions[0];
    const q = find(questions, c) ?? questions[0];
    await answerWith(vendorPortal, assessmentId, q, c.answer in (q.question.weightage ?? {}) ? c.answer : Object.keys(q.question.weightage ?? {})[0]);
    const bank = q.vendor_assessment_question_bank_id;

    const res = await vendorPortal.uploadEvidenceUrl(assessmentId, bank, "https://no-such-host.example.invalid/evidence.pdf", "AI unreachable link");
    expect(res.status, `link upload: ${res.message}`).toBe(200);
    const id = VendorPortalApi.evidenceIdOf(res);
    usedBanks.set(bank, assessmentId);
    const link = (await vendorPortal.waitForVerdicts(assessmentId, bank, [id], DATA.verdictTimeoutSeconds))[id];

    test.info().annotations.push({ type: "verdict:unreachable link", description: `${link?.llm_status} - ${link?.llm_message ?? ""}` });
    expect.soft(["rejected", "error"], verdictLine("unreachable link", link)).toContain(link?.llm_status);
    expect.soft(link?.llm_message ?? "", "the reason must say the link could not be read, not describe other evidence").toMatch(/could not|couldn't|unable|unreachable|failed|download|fetch|crawl/i);
  });

  test("TPRM-AI-005 the AI verdict is shown to the vendor on the evidence list @p1", async ({ anchorAssessment, vendorPortal }) => {
    const { assessmentId, questions } = anchorAssessment;
    const c = DATA.questions[0];
    const q = find(questions, c);
    test.skip(!q, `question "${c.match}" is not in the anchor assessment`);
    await answerWith(vendorPortal, assessmentId, q!, c.answer);
    const bank = q!.vendor_assessment_question_bank_id;

    const upload = await vendorPortal.uploadEvidence(assessmentId, bank, valid.txt("irrelevant.txt", c.evidence.irrelevant), "AI shown to vendor");
    const id = VendorPortalApi.evidenceIdOf(upload);

    await test.step("starts as processing", async () => {
      const row = (await vendorPortal.evidenceDocs(assessmentId, bank)).find((d) => d.id === id);
      expect.soft(["processing", "rejected", "accepted"], "initial status").toContain(row?.llm_status);
    });

    await test.step("ends with a verdict and a message", async () => {
      const row = (await vendorPortal.waitForVerdicts(assessmentId, bank, [id], DATA.verdictTimeoutSeconds))[id];
      expect.soft(row?.llm_status, verdictLine("irrelevant", row)).toBe("rejected");
      expect.soft((row?.llm_message ?? "").length).toBeGreaterThan(0);
    });
  });
});
