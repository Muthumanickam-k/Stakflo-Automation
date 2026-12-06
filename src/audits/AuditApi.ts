import { expect } from "@playwright/test";
import type { ApiClient, ApiResult } from "../api/ApiClient";

export interface AuditRow {
  id: string;
  audit_title: string;
  audit_type: "internal" | "external";
  status: string;
  framework_id?: string;
  framework?: { id?: string; name?: string } | null;
}

/** yyyy-mm-dd, `days` from today. */
export const isoDay = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Audits endpoints (routes/audit.php, prefix `audits`). The scenarios run on screen; this client prepares, verifies and cleans up. */
export class AuditApi {
  constructor(readonly api: ApiClient) {}

  async me(): Promise<{ id: string; name: string; email: string }> {
    const res = await this.api.get("/me");
    const user = (res.data as any)?.user;
    if (!user?.id) throw new Error(`GET /me gave no user (${res.status})`);
    return { id: String(user.id), name: String(user.name ?? ""), email: String(user.email ?? "") };
  }

  /** Every audit of the organization, any status. */
  async list(params: Record<string, string | number> = {}): Promise<AuditRow[]> {
    const res = await this.api.get("/audits/list", { params: { limit: 200, ...params } });
    if (!res.ok) throw new Error(`GET /audits/list -> ${res.status} ${res.message ?? ""}`);
    const rows = Array.isArray(res.body?.data) ? res.body.data : Array.isArray(res.data) ? res.data : [];
    return rows as AuditRow[];
  }

  /** Active frameworks the organization can audit. */
  async frameworks(): Promise<{ id: string; name: string; slug?: string }[]> {
    const res = await this.api.get("/certifications", { params: { type: "active" } });
    if (!res.ok) throw new Error(`GET /certifications -> ${res.status} ${res.message ?? ""}`);
    const d: any = res.data;
    const rows: any[] = Array.isArray(d) ? d : d?.certificates ?? d?.certifications ?? d?.data ?? [];
    return rows.filter((r) => r?.id).map((r) => ({ id: String(r.id), name: String(r.name ?? r.title ?? ""), slug: r.slug ? String(r.slug) : undefined }));
  }

  /** A framework with no audit yet (a cancelled audit does not count): only one internal and one external are allowed. */
  async freeFramework(): Promise<{ id: string; name: string; slug?: string } | undefined> {
    const used = new Set(
      (await this.list()).filter((a) => a.status !== "cancelled").map((a) => a.framework_id ?? a.framework?.id).filter(Boolean),
    );
    return (await this.frameworks()).find((f) => !used.has(f.id));
  }

  /** Raw create: returns the result so a rule violation can be asserted. */
  create(payload: Record<string, unknown>): Promise<ApiResult> {
    return this.api.post("/audits/create", payload);
  }

  /** A valid internal audit payload; override any field to break one rule. */
  internalPayload(frameworkId: string, userId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      audit_type: "internal",
      audit_title: `e2e-audit-${Date.now().toString(36)}`,
      framework_id: frameworkId,
      start_date: isoDay(30),
      end_date: isoDay(60),
      poc_id: userId,
      auditors: [{ auditor_id: userId }],
      in_scope: ["e2e in scope"], // the edit wizard needs at least one in-scope item
      // The edit wizard's Access Timeline needs both dates (the create wizard fills them from the audit dates).
      access_start_date: over.start_date ?? isoDay(30),
      access_end_date: over.end_date ?? isoDay(60),
      ...over,
    };
  }

  /** A valid external audit payload (not sent in the rule tests that must create nothing). */
  externalPayload(frameworkId: string, userId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      audit_type: "external",
      audit_title: `e2e-audit-ext-${Date.now().toString(36)}`,
      framework_id: frameworkId,
      start_date: isoDay(30),
      end_date: isoDay(60),
      poc_id: userId,
      auditor_organization: "E2E Auditors Ltd",
      auditors: [{ name: "E2E Auditor", email: "e2e-auditor@e2e.invalid" }],
      in_scope: ["e2e in scope"],
      access_start_date: isoDay(30),
      access_end_date: isoDay(60),
      ...over,
    };
  }

  /** Creates an internal audit and returns its id, found by title since the create reply may not carry it. */
  async createInternal(frameworkId: string, userId: string, over: Record<string, unknown> = {}): Promise<AuditRow> {
    const payload = this.internalPayload(frameworkId, userId, over);
    const res = await this.create(payload);
    expect(res.ok, `create internal audit -> ${res.status} ${res.message ?? ""}`).toBe(true);
    const found = (await this.list()).find((a) => a.audit_title === payload.audit_title);
    if (!found) throw new Error(`The new audit "${payload.audit_title}" is not in the list`);
    return found;
  }

  /** Creates the external audit for a framework that already has its internal audit, with the given auditor. */
  async createExternal(frameworkId: string, userId: string, auditor: { name: string; email: string }, over: Record<string, unknown> = {}): Promise<AuditRow> {
    const payload = this.externalPayload(frameworkId, userId, {
      start_date: isoDay(0),
      end_date: isoDay(30),
      access_start_date: isoDay(-1),
      access_end_date: isoDay(30),
      auditors: [auditor],
      ...over,
    });
    const res = await this.create(payload);
    expect(res.ok, `create external audit -> ${res.status} ${res.message ?? ""}`).toBe(true);
    const found = (await this.list()).find((a) => a.audit_title === payload.audit_title);
    if (!found) throw new Error(`The new audit "${payload.audit_title}" is not in the list`);
    return found;
  }

  /** The numbers on the audit overview cards (requirements, evidence, risk registers, findings, CAPA). */
  async overviewStats(id: string): Promise<{
    requirements: { total: number; in_progress: number; not_started: number; review_completed: number };
    evidence: { total: number };
    risk_registers: { total: number };
    findings: { finding: number; observation: number };
    capa: { open: number; closed: number };
  }> {
    const res = await this.api.get(`/audits/${id}/overview-stats`);
    expect(res.ok, `overview-stats -> ${res.status} ${res.message ?? ""}`).toBe(true);
    return res.data as any;
  }

  /** Tasks of the audit (findings, observations and CAPA are audit tasks). */
  async tasks(id: string): Promise<any[]> {
    const res = await this.api.get(`/audits/${id}/tasks`);
    expect(res.ok, `audit tasks -> ${res.status} ${res.message ?? ""}`).toBe(true);
    const d: any = res.data;
    return Array.isArray(d) ? d : d?.tasks ?? d?.data ?? [];
  }

  /** The control categories of a framework: the units of scope and of auditor assignment. */
  async controlCategories(frameworkId: string): Promise<{ category: string }[]> {
    const res = await this.api.get(`/framework/${frameworkId}/control-categories`);
    expect(res.ok, `control-categories -> ${res.status} ${res.message ?? ""}`).toBe(true);
    const list = res.body?.data?.categories ?? (res.data as any)?.categories ?? [];
    return (list as any[]).filter((c) => c?.category);
  }

  /** A requirement as the right-hand panel loads it: controls, evidences, findings and CAPA. */
  async requirement(auditId: string, clauseId: string) {
    const res = await this.api.get(`/audits/${auditId}/requirements/${clauseId}`);
    return { res, data: res.data as any };
  }

  /** The audit as an auditor of the audit's own login sees it (use with an API client signed in as that auditor). */
  update(id: string, payload: Record<string, unknown>) {
    return this.api.post(`/audits/${id}/update`, payload);
  }

  get(id: string) {
    return this.api.get(`/audits/${id}`);
  }

  remove(id: string) {
    return this.api.delete(`/audits/${id}`);
  }
}
