import * as fs from "node:fs";
import type { ApiResult } from "../api/ApiClient";
import { tprmFile } from "./tprmData";
import { pickAnswer, type AssessmentQuestion, type VendorPortalApi } from "./VendorApi";
import { expect } from "@playwright/test";

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  exe: "application/x-msdownload",
};

/** A file from test-data/tprm/files as an upload payload for `VendorPortalApi.uploadEvidence`. */
export function evidenceFile(name = "evidence-policy.pdf") {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return { name, mimeType: MIME[ext] ?? "application/octet-stream", buffer: fs.readFileSync(tprmFile(name)) };
}

/** Laravel validation errors (`errors` map) of an API result, or {}. */
export function fieldErrors(res: ApiResult): Record<string, string[]> {
  return (res.body?.errors ?? {}) as Record<string, string[]>;
}

/** Answers one question with a specific option key (e.g. "Yes"), failing the test if the API refuses. */
export async function answerWith(portal: VendorPortalApi, assessmentId: string, q: AssessmentQuestion, optionKey: string): Promise<void> {
  const weight = q.question.weightage?.[optionKey];
  if (weight === undefined) throw new Error(`Question "${q.question.question}" has no option "${optionKey}".`);
  const res = await portal.answer(assessmentId, q.vendor_assessment_question_bank_id, { [optionKey]: weight });
  expect(res.status, `answer "${q.question.question}" = ${optionKey}: ${res.message}`).toBe(200);
}

/** Answers the question with its first option (enough to unlock evidence upload). */
export const answerFirstOption = (portal: VendorPortalApi, assessmentId: string, q: AssessmentQuestion) =>
  answerWith(portal, assessmentId, q, Object.keys(q.question.weightage ?? {})[0]);

/** Answers every given question through the vendor API (one call each), failing on the first refusal. */
export async function answerAll(
  portal: VendorPortalApi,
  assessmentId: string,
  questions: AssessmentQuestion[],
  opts: { wantEvidence?: boolean } = {},
): Promise<void> {
  for (const q of questions) {
    const { answer } = pickAnswer(q.question, opts);
    const res = await portal.answer(assessmentId, q.vendor_assessment_question_bank_id, answer);
    expect(res.status, `answer "${q.question.question}": ${res.message}`).toBe(200);
  }
}
