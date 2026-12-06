import type { ApiClient } from "../api/ApiClient";
import { uniqueName } from "../utils/data";

export interface RiskRow {
  id: string;
  riskId: string;
  scenario: string | null;
  category: string | null;
  status: string;
  treatment: string | null;
  ownerId: string | null;
}

export interface NewRisk {
  name: string;
  description: string;
  category: string;
  control_ids: string[];
  inherent_likelihood: number;
  inherent_impact: number;
  status: "open" | "closed";
  identified_date: string;
}

export type TreatmentType = "mitigate" | "avoid" | "accept" | "transfer";

/** YYYY-MM-DD, `days` from today. */
export const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A made-up scenario name. The tag keeps it unique and findable by search. */
export const newRiskName = (label = "risk") => `Automation ${uniqueName(label)}`;

const rows = (res: { data: any }): any[] => (Array.isArray(res.data) ? res.data : res.data?.data ?? []);

/** Used to prepare, check and remove data; the scenarios themselves run on screen. */
export class RiskApi {
  constructor(readonly api: ApiClient) {}

  /** First control the organization has; a manual scenario must be linked to at least one. */
  async firstControlId(): Promise<string> {
    const res = await this.api.get("/controls", { params: { page: 1, limit: 5, include_catalog: 0 } });
    if (!res.ok) throw new Error(`GET /controls -> ${res.status} ${res.message ?? ""}`);
    const list: any[] = rows(res).length ? rows(res) : res.body?.data?.data ?? [];
    const id = list[0]?.id;
    if (!id) throw new Error("The organization has no controls; a manual risk scenario needs one.");
    return String(id);
  }

  async firstCategory(): Promise<string> {
    const res = await this.api.get("/evidence/library/category-filters");
    const category = rows(res).find((c: unknown) => typeof c === "string" && c.trim() && !/^(high|medium|low|critical|p[123])$/i.test(c));
    if (!category) throw new Error("No risk category is available.");
    return category as string;
  }

  async newRisk(overrides: Partial<NewRisk> = {}): Promise<NewRisk> {
    return {
      name: newRiskName(),
      description: "Created by the automation suite.",
      category: await this.firstCategory(),
      control_ids: [await this.firstControlId()],
      inherent_likelihood: 3,
      inherent_impact: 4,
      status: "open",
      identified_date: new Date().toISOString().slice(0, 10),
      ...overrides,
    };
  }

  create(risk: object) {
    return this.api.post("/risk-register/create", risk);
  }

  show(id: string) {
    return this.api.get(`/risk-register/${id}`);
  }

  remove(id: string) {
    return this.api.delete(`/risk-register/${id}`);
  }

  /** The role may delete when a delete on an unknown id is answered 404 and not 403 (permission refused). */
  async canDelete(): Promise<boolean> {
    return (await this.remove("00000000-0000-4000-8000-000000000000")).status !== 403;
  }

  /** Id of the signed-in user, to make them the risk owner (a plan needs an owner). */
  async myId(): Promise<string> {
    const res = await this.api.get("/me");
    const id = res.data?.id ?? res.data?.user?.id;
    if (!id) throw new Error(`GET /me -> ${res.status}: no user id`);
    return String(id);
  }

  setOwner(riskId: string, ownerId: string) {
    return this.api.post(`/risk-register/${riskId}/owner`, { owner_id: ownerId });
  }

  /** Adds a manual finding and returns its id. */
  async addFinding(riskId: string, title = "Automation finding"): Promise<string> {
    const res = await this.api.post(`/risk-register/${riskId}/findings`, { title, source_key: uniqueName("finding"), source_type: "manual" });
    if (!res.ok) throw new Error(`add finding -> ${res.status} ${res.message ?? ""}`);
    return String(res.data.finding_id);
  }

  /** Creates a treatment plan on the given findings. Accept and transfer carry the extra fields they require. */
  createPlan(riskId: string, type: TreatmentType, findingIds: string[]) {
    const extras = type === "accept" || type === "transfer" ? { justification: "Automation exception", expires_at: futureDate(7) } : {};
    const transfer = type === "transfer" ? { impact_cap: 2, transfer_method: "cyber_insurance", evidence: "Automation coverage", starts_at: futureDate(0) } : {};
    return this.api.post(`/risk-register/${riskId}/plans`, { treatment_type: type, scope_type: "findings", finding_ids: findingIds, ...extras, ...transfer });
  }

  list(params: Record<string, string | number> = {}) {
    return this.api.get("/risk-register/list", { params: { limit: 50, ...params } });
  }

  async find(name: string): Promise<RiskRow | undefined> {
    const res = await this.list({ search: name });
    if (!res.ok) throw new Error(`GET /risk-register/list -> ${res.status} ${res.message ?? ""}`);
    return (rows(res) as RiskRow[]).find((r) => r.scenario === name);
  }

  async removeByName(name: string): Promise<void> {
    const found = await this.find(name).catch(() => undefined);
    if (!found) return;
    const res = await this.remove(found.id);
    if (!res.ok) throw new Error(`could not delete risk "${name}": ${res.status} ${res.message ?? ""}`);
  }
}
