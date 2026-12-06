import type { ApiClient, ApiResult } from "../api/ApiClient";
import type { VendorPayload } from "./tprmData";

export interface VendorListItem {
  id: string;
  business_name: string;
  poc_name: string;
  details?: { email: string; status: string; contact_phone?: string };
  vendor_assessments_list?: Assessment[];
}

export interface Assessment {
  id: string;
  vendor_id: string;
  status: "pending" | "in-progress" | "submitted" | "inreview" | "completed" | string;
  data_exposure: string;
  due_date?: string;
  questions_count?: number;
  page?: string;
}

export interface EvidenceDoc {
  id: string;
  name: string;
  url: string | null;
  has_file: boolean;
  /** "processing" -> "accepted" | "rejected" | "error" once the AI answers. */
  llm_status: string | null;
  llm_message: string | null;
}

export interface QuestionBank {
  id: string;
  question: string;
  type: "radio" | "checkbox" | "dropdown" | "text" | "document" | string;
  weightage: Record<string, number> | null;
  is_attachment: string[] | null;
  data_exposure: string;
}

export interface AssessmentQuestion {
  id: string;
  vendor_assessment_id: string;
  vendor_assessment_question_bank_id: string;
  answer: Record<string, number> | null;
  status: string | null;
  review_status: string;
  rejection_reason: string | null;
  evidence_documents?: unknown[];
  question: QuestionBank;
}

/** Admin-side TPRM endpoints (routes/vendor.php, auth:api). */
export class VendorAdminApi {
  constructor(readonly api: ApiClient) {}

  create(payload: VendorPayload): Promise<ApiResult> {
    return this.api.post("/vendor/store", payload);
  }

  async list(search?: string): Promise<VendorListItem[]> {
    const res = await this.api.get("/vendor/list", { params: search ? { search, per_page: 100 } : { per_page: 100 } });
    if (!res.ok) throw new Error(`GET /vendor/list -> ${res.status} ${res.message ?? ""}`);
    return (res.data?.data ?? res.data ?? []) as VendorListItem[];
  }

  /** /vendor/store returns no id, so vendors are found by their (unique-per-org) email. */
  async findByEmail(email: string): Promise<VendorListItem | undefined> {
    const items = await this.list(email);
    return items.find((v) => v.details?.email?.toLowerCase() === email.toLowerCase());
  }

  /** Creates and returns the vendor, failing the test with the API message when creation fails. */
  async createAndFind(payload: VendorPayload): Promise<VendorListItem> {
    const res = await this.create(payload);
    if (!res.ok) throw new Error(`POST /vendor/store -> ${res.status} ${res.message ?? ""} ${JSON.stringify(res.body?.errors ?? {})}`);
    const vendor = await this.findByEmail(payload.email);
    if (!vendor) throw new Error(`Vendor ${payload.email} created but not found in /vendor/list`);
    return vendor;
  }

  update(vendorId: string, payload: VendorPayload): Promise<ApiResult> {
    return this.api.post(`/vendor/update/${vendorId}`, payload);
  }

  remove(vendorId: string): Promise<ApiResult> {
    return this.api.delete(`/vendor/remove/${vendorId}`);
  }

  /** Removes the vendor if it still exists (teardown helper; never throws). */
  async removeIfPresent(email: string): Promise<void> {
    const v = await this.findByEmail(email).catch(() => undefined);
    if (v) await this.remove(v.id);
  }

  resendInvite(vendorId: string): Promise<ApiResult> {
    return this.api.post("/vendor/resend-invite", { vendor_id: vendorId });
  }

  async assessments(vendorId: string): Promise<Assessment[]> {
    const res = await this.api.get(`/vendor/assessment-tool-list/${vendorId}`);
    if (!res.ok) throw new Error(`GET assessment-tool-list -> ${res.status} ${res.message ?? ""}`);
    return (res.data?.data ?? res.data ?? []) as Assessment[];
  }

  async latestAssessment(vendorId: string): Promise<Assessment> {
    const list = await this.assessments(vendorId);
    if (!list.length) throw new Error(`Vendor ${vendorId} has no assessments`);
    return list[0];
  }

  async questions(assessmentId: string): Promise<AssessmentQuestion[]> {
    const res = await this.api.get(`/vendor/assessment/questions/${assessmentId}`);
    if (!res.ok) throw new Error(`GET assessment questions -> ${res.status} ${res.message ?? ""}`);
    return (res.data?.questions ?? []) as AssessmentQuestion[];
  }

  review(questionId: string, status: "approved" | "rejected", rejectionReason?: string): Promise<ApiResult> {
    return this.api.post(`/vendor/assessment/questions/${questionId}/review`, {
      status,
      ...(rejectionReason !== undefined ? { rejection_reason: rejectionReason } : {}),
    });
  }

  bulkApprove(assessmentId: string, questionIds: string[]): Promise<ApiResult> {
    return this.api.post(`/vendor/assessment/${assessmentId}/bulk-approve`, { question_ids: questionIds });
  }

  sendRejectionNotice(assessmentId: string): Promise<ApiResult> {
    return this.api.post(`/vendor/assessment/${assessmentId}/rejection-notice`, {});
  }

  resetAnswers(assessmentId: string): Promise<ApiResult> {
    return this.api.post(`/vendor/assessment/${assessmentId}/reset-answers`, {});
  }

  reassign(vendorId: string, body: Record<string, string>): Promise<ApiResult> {
    return this.api.post(`/vendor/reassign-new-assessment/${vendorId}`, { vendor_id: vendorId, ...body });
  }
}

/** Vendor-portal endpoints (auth:vendors). */
export class VendorPortalApi {
  constructor(readonly api: ApiClient) {}

  profile = () => this.api.get("/vendor/get-profile");
  info = () => this.api.get("/vendor/get-info");
  assessmentList = () => this.api.get("/vendor/assessment-list");

  async questions(assessmentId: string): Promise<AssessmentQuestion[]> {
    const res = await this.api.get(`/vendor/assessment/${assessmentId}/questions`);
    if (!res.ok) throw new Error(`GET vendor assessment questions -> ${res.status} ${res.message ?? ""}`);
    return (res.data?.questions ?? res.data ?? []) as AssessmentQuestion[];
  }

  /** Same payload the portal sends: answer is a JSON object {option: weight}. */
  answer(assessmentId: string, questionBankId: string, answer: Record<string, number>): Promise<ApiResult> {
    return this.api.post("/vendor/assessment/questions/store", {
      vendor_assessment_id: assessmentId,
      vendor_assessment_question_bank_id: questionBankId,
      answer: JSON.stringify(answer),
    });
  }

  uploadEvidence(assessmentId: string, questionBankId: string, file: { name: string; mimeType: string; buffer: Buffer }, title = "E2E evidence") {
    return this.api.post(`/vendor/assessment/store-assessment-docs/${assessmentId}/${questionBankId}`, undefined, {
      multipart: { title, file },
    });
  }

  /** Evidence given as a link instead of a file. */
  uploadEvidenceUrl(assessmentId: string, questionBankId: string, url: string, title = "E2E evidence link") {
    return this.api.post(`/vendor/assessment/store-assessment-docs/${assessmentId}/${questionBankId}`, undefined, {
      multipart: { title, url },
    });
  }

  /** Evidence rows of one question, as the portal shows them (with the AI verdict in llm_status / llm_message). */
  async evidenceDocs(assessmentId: string, questionBankId: string): Promise<EvidenceDoc[]> {
    const res = await this.api.get(`/vendor/assessment/get-assessment-docs/${assessmentId}/${questionBankId}`);
    if (!res.ok) throw new Error(`GET assessment docs -> ${res.status} ${res.message ?? ""}`);
    return (res.data ?? []) as EvidenceDoc[];
  }

  deleteEvidence(evidenceId: string): Promise<ApiResult> {
    return this.api.delete(`/vendor/assessment/assessment-docs/${evidenceId}/delete`);
  }

  /**
   * Polls until every listed evidence row has left "processing" (the AI verdict arrives through a webhook).
   * Returns the final rows by id; rows still processing at the deadline keep llm_status "processing".
   */
  async waitForVerdicts(assessmentId: string, questionBankId: string, evidenceIds: string[], timeoutSeconds = 180): Promise<Record<string, EvidenceDoc>> {
    const deadline = Date.now() + timeoutSeconds * 1000;
    let docs: Record<string, EvidenceDoc> = {};
    for (;;) {
      docs = Object.fromEntries((await this.evidenceDocs(assessmentId, questionBankId)).map((d) => [d.id, d]));
      const pending = evidenceIds.filter((id) => !docs[id] || docs[id].llm_status === "processing" || docs[id].llm_status == null);
      if (pending.length === 0 || Date.now() > deadline) return docs;
      await new Promise((resolve) => setTimeout(resolve, 4_000));
    }
  }

  /**
   * Waits until no evidence of the question is still "processing" (best effort, never throws).
   * Late AI results are matched to files by question, so a test that leaves files processing can
   * hand its verdict to the next test's files; call this before releasing the shared assessment.
   */
  async waitForQuiet(assessmentId: string, questionBankId: string, timeoutSeconds = 120): Promise<void> {
    const deadline = Date.now() + timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      const docs = await this.evidenceDocs(assessmentId, questionBankId).catch(() => []);
      if (!docs.some((d) => d.llm_status === "processing")) return;
      await new Promise((resolve) => setTimeout(resolve, 4_000));
    }
  }

  /** Evidence id from an upload response. */
  static evidenceIdOf(res: ApiResult): string {
    const id = res.data?.evidence_id ?? res.data?.llm_evidence_response?.evidence_id;
    if (!id) throw new Error(`Upload response has no evidence_id: ${JSON.stringify(res.body).slice(0, 300)}`);
    return String(id);
  }

  /** The "Select Provider" submit (AI pre-fill). Multipart field names exactly as the portal sends them. */
  llmProcess(fields: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>): Promise<ApiResult> {
    return this.api.post("/vendor/llm-process/process", undefined, { multipart: fields });
  }

  updateProfile(payload: Record<string, string>): Promise<ApiResult> {
    return this.api.post("/vendor/profile-update", payload);
  }

  complete(assessmentId: string): Promise<ApiResult> {
    return this.api.post(`/vendor/assessment/${assessmentId}/complete`, {});
  }

  skipAiPrefill(): Promise<ApiResult> {
    return this.api.post("/vendor/update-page-status", { page: "assessment-questions" });
  }
}

/** Evidence is required when the chosen answer key is listed in the question's is_attachment. */
export function evidenceRequired(q: QuestionBank, answerKey: string): boolean {
  const triggers = (q.is_attachment ?? []).map((t) => String(t).toLowerCase().trim());
  return triggers.includes(answerKey.toLowerCase().trim());
}

/** Picks an answer option for a question, preferring one that does not trigger evidence. */
export function pickAnswer(q: QuestionBank, opts: { wantEvidence?: boolean } = {}): { key: string; answer: Record<string, number> } {
  const options = Object.keys(q.weightage ?? {});
  if (!options.length) throw new Error(`Question "${q.question}" has no options (type ${q.type})`);
  const ordered = opts.wantEvidence
    ? [...options.filter((o) => evidenceRequired(q, o)), ...options]
    : [...options.filter((o) => !evidenceRequired(q, o)), ...options];
  const key = ordered[0];
  return { key, answer: { [key]: q.weightage![key] } };
}
