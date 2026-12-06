import type { ApiClient } from "../api/ApiClient";
import { getUser } from "../config/users";
import { uniqueName } from "../utils/data";

export interface Employee {
  id: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  employee_status: "Active" | "Inactive" | string;
  employee_type: string;
}

export type NewEmployee = Omit<Employee, "id">;

/** Employees must use the organization's email domain (EmployeeOrganizationEmailDomain). */
export const workDomain = () => process.env.WORKFORCE_EMAIL_DOMAIN?.trim() || getUser("admin").email.split("@")[1];

/** A made-up employee. Names are letters only; the tag keeps them unique and findable. */
export function newEmployee(label = "emp"): NewEmployee {
  const tag = uniqueName(label).toLowerCase();
  const letters = tag.replace(/[^a-z0-9]/g, "").replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
  return {
    name: `Automation ${letters.slice(-12)}`,
    email: `${tag}@${workDomain()}`,
    department: "Security",
    designation: "Analyst",
    employee_status: "Active",
    employee_type: "Full-time",
  };
}

/** Used to prepare, check and remove data; the scenarios themselves run on screen. */
export class WorkforceApi {
  constructor(readonly api: ApiClient) {}

  create(employee: Partial<NewEmployee>) {
    return this.api.post("/employee/create", employee);
  }

  async find(email: string): Promise<Employee | undefined> {
    const res = await this.api.get("/employee/list", { params: { search: email, per_page: 50 } });
    if (!res.ok) throw new Error(`GET /employee/list -> ${res.status} ${res.message ?? ""}`);
    const rows: any = Array.isArray(res.data) ? res.data : (res.data as any)?.data ?? [];
    return (rows as Employee[]).find((e) => e.email.toLowerCase() === email.toLowerCase());
  }

  async removeIfPresent(email: string): Promise<void> {
    const found = await this.find(email).catch(() => undefined);
    if (found) await this.api.delete(`/employee/delete/${found.id}`);
    const staged = await this.api.get("/employee/import-staging", { params: { search: email } });
    const rows: any = Array.isArray(staged.data) ? staged.data : (staged.data as any)?.data ?? [];
    for (const row of rows.filter((r: any) => r.email?.toLowerCase() === email.toLowerCase())) {
      await this.api.delete(`/employee/import-staging/${row.id}`);
    }
  }
}
