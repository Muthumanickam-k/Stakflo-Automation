import { expect } from "@playwright/test";
import type { ApiClient, ApiResult } from "../api/ApiClient";

export interface PolicyVersion {
  id: string;
  version: string;
  status: string;
  is_current: boolean;
  department?: string | null;
  owner_name?: string | null;
  published_at?: string | null;
  expired_at?: string | null;
  next_review_at?: string | null;
  created_at?: string | null;
  approvers: { id: string; approver_id: string; status: string; rejection_reason?: string | null }[];
}

export interface Policy {
  id: string;
  title: string;
  status: string;
  policy_versions: PolicyVersion[];
}

/** Admin-side policy endpoints (routes/policy.php). Creation is asynchronous: poll with `waitForPolicy`. */
export class PolicyApi {
  constructor(readonly api: ApiClient) {}

  async me(): Promise<{ id: string; name: string; email: string }> {
    const res = await this.api.get("/me");
    const user = (res.data as any)?.user;
    if (!user?.id) throw new Error(`GET /me gave no user (${res.status})`);
    return { id: String(user.id), name: String(user.name ?? ""), email: String(user.email ?? "") };
  }

  // Creation and approval happen on screen; this client only reads state and cleans up.
  async libraryTemplates(): Promise<{ title: string }[]> {
    const res = await this.api.get("/policies/available-templates");
    if (!res.ok) throw new Error(`available-templates -> ${res.status} ${res.message ?? ""}`);
    const rows: any = Array.isArray(res.data) ? res.data : (res.data as any)?.templates ?? (res.data as any)?.data ?? [];
    return rows.filter((r: any) => r?.title);
  }

  // --- reading -------------------------------------------------------------------
  async list(params: Record<string, string | number> = {}): Promise<{ id: string; title: string; status: string }[]> {
    const res = await this.api.get("/policies", { params: { limit: 200, ...params } });
    if (!res.ok) throw new Error(`GET /policies -> ${res.status} ${res.message ?? ""}`);
    return (res.data ?? []) as { id: string; title: string; status: string }[];
  }

  async get(id: string): Promise<Policy> {
    const res = await this.api.get(`/policy/${id}`);
    if (!res.ok) throw new Error(`GET /policy/${id} -> ${res.status} ${res.message ?? ""}`);
    return ((res.data as any)?.policy_versions ? res.data : res.body) as Policy;
  }

  async waitForPolicy(title: string, onFound?: (found: { id: string }) => void, timeoutMs = 8 * 60_000): Promise<Policy> {
    let id = "";
    await expect
      .poll(async () => (id = (await this.list().catch(() => [])).find((p) => p.title === title)?.id ?? ""), {
        message: `policy "${title}" appears in the list`,
        timeout: timeoutMs,
        intervals: [5_000, 10_000],
      })
      .not.toBe("");
    onFound?.({ id });
    // The server sometimes drops the connection while a new policy is still processing: keep polling.
    await expect
      .poll(async () => (await this.get(id).catch(() => null))?.policy_versions.length ?? 0, { timeout: timeoutMs, intervals: [5_000] })
      .toBeGreaterThan(0);
    return this.get(id);
  }

  /** The signed-in user's latest notifications, newest first. */
  async notifications(limit = 30): Promise<{ id: string; message: string }[]> {
    const res = await this.api.get("/notifications", { params: { limit } });
    const rows: any[] = (res.data as any)?.notifications ?? [];
    return rows.map((n) => ({ id: String(n.id), message: String(n.message ?? n.data?.message ?? "") }));
  }

  async notificationMessages(limit = 30): Promise<string[]> {
    return (await this.notifications(limit)).map((n) => n.message);
  }

  /**
   * Remembers the notifications that exist now. The returned function gives the text of a refusal that arrived
   * since (duplicate title, not a valid policy, unreadable file), or "" if there is none, so a wait can stop early.
   */
  async refusalWatcher(): Promise<() => Promise<string>> {
    const seen = new Set((await this.notifications(50).catch(() => [])).map((n) => n.id));
    return async () =>
      (await this.notifications(50).catch(() => [])).find(
        (n) => !seen.has(n.id) && /already exists|are not valid|not a valid|Failed to (fetch or )?extract|not a policy|too vague/i.test(n.message),
      )?.message ?? "";
  }

  /** Waits for a notification whose text contains `needle` and returns its full text. */
  async waitForNotification(needle: string, timeoutMs = 3 * 60_000): Promise<string> {
    let found = "";
    await expect
      .poll(async () => (found = (await this.notificationMessages().catch(() => [])).find((m) => m.includes(needle)) ?? ""), {
        message: `a notification mentioning "${needle}"`,
        timeout: timeoutMs,
        intervals: [5_000, 10_000],
      })
      .not.toBe("");
    return found;
  }

  async ids(): Promise<Set<string>> {
    // One retry: QA sometimes drops an idle connection.
    return new Set((await this.list().catch(() => this.list())).map((p) => p.id));
  }

  /**
   * The policy that appeared since `before` and has a version. Found by ID, because processing may
   * rename an imported policy and replaces its placeholder.
   */
  async waitForNewPolicy(
    before: Set<string>,
    onFound: (found: { id: string }) => void,
    timeoutMs = 8 * 60_000,
    refusal?: () => Promise<string>,
  ): Promise<Policy> {
    let found: Policy | undefined;
    const seen = new Set<string>();
    await expect
      .poll(
        async () => {
          // A refusal notification means the policy will never appear: stop now instead of waiting it out.
          const refused = refusal ? await refusal() : "";
          if (refused) throw new Error(`The import was refused: ${refused}`);
          for (const row of await this.list().catch(() => [])) {
            if (before.has(row.id)) continue;
            if (!seen.has(row.id)) {
              seen.add(row.id);
              onFound({ id: row.id });
            }
            const policy = await this.get(row.id).catch(() => null);
            if (policy?.policy_versions.length) return Boolean((found = policy));
          }
          return false;
        },
        { message: "the new policy has a version", timeout: timeoutMs, intervals: [5_000, 10_000] },
      )
      .toBe(true);
    return found!;
  }

  /** The newest version (highest version number). */
  async latestVersion(id: string): Promise<PolicyVersion> {
    const versions = [...(await this.get(id)).policy_versions];
    versions.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
    return versions[versions.length - 1];
  }

  publish(id: string, versionId: string) {
    return this.api.post("/policy-publish", { org_policy_id: id, policy_version_id: versionId });
  }

  archive(id: string) {
    return this.api.post("/policy-archive", { org_policy_id: id });
  }
}
