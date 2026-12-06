import * as fs from "node:fs";
import * as path from "node:path";
import type { ApiClient } from "../api/ApiClient";
import { env } from "../config/env";
import { uniqueName } from "../utils/data";

/** test-data/tprm — reusable TPRM data (see its README). */
export const TPRM_DIR = path.join(env.root, "test-data", "tprm");
export const tprmFile = (name: string) => path.join(TPRM_DIR, "files", name);

export interface ContractOffsets {
  startInDays: number;
  endInDays: number;
  dueInDays: number;
}

export interface VendorTemplate {
  business_name?: string;
  poc_name: string;
  email?: string;
  emailDomain?: string;
  website_url?: string;
  category: string;
  subCategory: string | null;
  country?: string;
  country_by?: string;
  phone?: string;
  address?: string;
  data_exposure: "high" | "medium" | "low";
  contract: ContractOffsets;
}

export interface CaseRow {
  case: string;
  set?: Record<string, string>;
  omit?: string[];
  dates?: ContractOffsets;
  field?: string;
  message?: string;
}

interface TprmData {
  anchorVendor: Required<Pick<VendorTemplate, "business_name" | "email">> & VendorTemplate;
  disposableVendor: VendorTemplate & { emailDomain: string };
  invalidCreate: CaseRow[];
  edgeCreate: CaseRow[];
  suspectCreate: CaseRow[];
  rejectionReason: string;
}

export const TPRM: TprmData = JSON.parse(fs.readFileSync(path.join(TPRM_DIR, "vendors.json"), "utf8"));

/** yyyy-MM-dd for today + n days in the env's timezone (backend compares against "today"). */
export function isoDay(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const local = new Date(d.toLocaleString("en-US", { timeZone: process.env.APP_TIMEZONE || "Asia/Kolkata" }));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
}

export function contractDates(c: ContractOffsets) {
  return {
    contract_start_date: isoDay(c.startInDays),
    contract_end_date: isoDay(c.endInDays),
    assessment_due_date: isoDay(c.dueInDays),
  };
}

/**
 * Expands case-table placeholders: {{unique}}, {{uniqueLower}}, {{repeat:X:n}} (n copies of X) and
 * {{fillTo:X:n}} (pads the whole value with X to exactly n characters).
 */
export function expand(value: string, unique: string): string {
  let out = value
    .replace(/\{\{uniqueLower\}\}/g, unique.toLowerCase())
    .replace(/\{\{unique\}\}/g, unique)
    .replace(/\{\{repeat:(.):(\d+)\}\}/g, (_, ch: string, n: string) => ch.repeat(Number(n)));
  const fill = out.match(/\{\{fillTo:(.):(\d+)\}\}/);
  if (fill) {
    const without = out.replace(fill[0], "");
    out = without + fill[1].repeat(Math.max(0, Number(fill[2]) - without.length));
  }
  return out;
}

// ---------- environment lookups (cached per worker) ----------

interface Lookups {
  categories: { id: string; name: string; sub_categories?: { id: string; name: string }[] }[];
  countries: string[];
}
let lookups: Lookups | null = null;

export async function loadLookups(api: ApiClient): Promise<Lookups> {
  if (lookups) return lookups;
  const cats = await api.get("/categories");
  const countries = await api.get("/countries");
  if (!cats.ok) throw new Error(`GET /categories -> ${cats.status}`);
  lookups = {
    categories: cats.data ?? [],
    countries: ((countries.data ?? []) as { name: string }[]).map((c) => c.name),
  };
  return lookups;
}

export async function resolveCategory(api: ApiClient, category: string, subCategory: string | null) {
  const { categories } = await loadLookups(api);
  const cat = categories.find((c) => c.name.toLowerCase() === category.toLowerCase());
  if (!cat) throw new Error(`Category "${category}" not found in ${env.name}. Available: ${categories.map((c) => c.name).join(", ")}`);
  let subs = cat.sub_categories;
  if (!subs?.length) {
    const res = await api.get(`/categories/${cat.id}/subcategories`);
    subs = res.data ?? [];
  }
  const sub = subCategory ? subs!.find((s) => s.name.toLowerCase() === subCategory.toLowerCase()) : subs![0];
  if (!sub) throw new Error(`Sub-category "${subCategory ?? "(first)"}" not found under "${category}".`);
  return { category_id: cat.id, sub_category_id: sub.id, categoryName: cat.name, subCategoryName: sub.name };
}

// ---------- payload builders ----------

export type VendorPayload = Record<string, string>;

export async function buildPayload(api: ApiClient, t: VendorTemplate, overrides: Partial<VendorPayload> = {}): Promise<VendorPayload> {
  const { category_id, sub_category_id } = await resolveCategory(api, t.category, t.subCategory);
  const payload: VendorPayload = {
    business_name: t.business_name ?? "",
    poc_name: t.poc_name,
    email: t.email ?? "",
    website_url: t.website_url ?? "",
    category_id,
    sub_category_id,
    phone: t.phone ?? "",
    address: t.address ?? "",
    country: t.country ?? "",
    country_by: t.country_by ?? "",
    data_exposure: t.data_exposure,
    ...contractDates(t.contract),
  };
  for (const [k, v] of Object.entries(overrides)) if (v !== undefined) payload[k] = v;
  return payload;
}

/** A unique, sweepable vendor payload from the disposable template. */
export async function disposablePayload(api: ApiClient, label: string, overrides: Partial<VendorPayload> = {}) {
  const name = uniqueName(`vendor-${label}`);
  const t = TPRM.disposableVendor;
  return buildPayload(api, { ...t, business_name: name, email: `${name.toLowerCase()}@${t.emailDomain}` }, overrides);
}

/** The Add Vendor *form* values for a template (labels, not ids), for UI specs. */
export async function uiFormFor(api: ApiClient, t: VendorTemplate, identity: { name: string; email: string }) {
  const { categoryName, subCategoryName } = await resolveCategory(api, t.category, t.subCategory);
  const d = contractDates(t.contract);
  return {
    dataExposure: (t.data_exposure[0].toUpperCase() + t.data_exposure.slice(1)) as "High" | "Medium" | "Low",
    organizationName: identity.name,
    representativeName: t.poc_name,
    email: identity.email,
    website: t.website_url,
    category: categoryName,
    subCategory: subCategoryName,
    contractStart: d.contract_start_date,
    contractEnd: d.contract_end_date,
    assessmentDue: d.assessment_due_date,
    phone: t.phone,
    address: t.address,
    countryHeadquarters: t.country,
    countryIncorporation: t.country_by,
  };
}

/** Applies a case-table row (set / omit / dates) to a valid payload. */
export function applyCase(base: VendorPayload, row: CaseRow, unique: string): VendorPayload {
  const out: VendorPayload = { ...base };
  if (row.dates) Object.assign(out, contractDates(row.dates));
  for (const [k, v] of Object.entries(row.set ?? {})) out[k] = expand(v, unique);
  for (const k of row.omit ?? []) delete out[k];
  return out;
}

// ---------- persisted state (reused across runs) ----------

export interface TprmState {
  anchorVendorId?: string;
  anchorAssessmentId?: string;
  anchorEmail?: string;
  createdAt?: string;
  updatedAt?: string;
}

const stateFile = path.join(TPRM_DIR, "state", `${env.name}.json`);

export function readState(): TprmState {
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {
    return {};
  }
}

export function writeState(patch: TprmState): TprmState {
  const next = { ...readState(), ...patch, updatedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(next, null, 2) + "\n");
  return next;
}
