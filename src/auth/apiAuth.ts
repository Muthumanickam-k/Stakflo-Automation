import { request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import { ApiClient, type ApiResult } from "../api/ApiClient";
import type { Portal, TestUser } from "../config/users";
import { freshTotp, secondsLeftInStep } from "./totp";

/** Login / logout paths of each portal's API (password portals sign in with one call). */
export const AUTH_API = {
  admin: { login: "/login", logout: "/logout", forgot: "/forgot-password" },
  vendor: { login: "/vendor/login", logout: "/vendor/logout", forgot: "/vendor/forgot-password" },
  audit: { login: "/auditor/login", logout: "/auditor/logout", forgot: "/auditor/forgot-password" },
  policy: { login: "/employee/login", logout: "/employee/policies/logout", forgot: "/employee/forgot-password" },
} as const satisfies Record<Portal, { login: string; logout: string; forgot: string }>;

export interface ApiSession {
  api: ApiClient;
  context: APIRequestContext;
  /** The response that issued the session cookies. */
  response: ApiResult;
}

/**
 * A new, private session made through the API (never the worker's cached one), so the test may
 * revoke it. The caller disposes `context`.
 */
export async function apiLogin(user: TestUser): Promise<ApiSession> {
  // Explicitly empty, so a test signed in as a role does not leak its cookies into this session.
  const context = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } });
  const api = new ApiClient(context, user.portal, user.orgDomain);
  let response = await api.post(AUTH_API[user.portal].login, { email: user.email, password: user.password }, { noRefresh: true });
  if (user.portal === "admin" && response.ok) {
    const tempToken = response.data?.temp_token;
    const verify = async () =>
      api.post("/verify-2fa", { temp_token: tempToken, code: await freshTotp(user.totpSecret!) }, { noRefresh: true });
    response = await verify();
    // A code can be used once: another login of this user may just have spent this step's code.
    if (response.status === 400) {
      await new Promise((resolve) => setTimeout(resolve, secondsLeftInStep() * 1000 + 500));
      response = await verify();
    }
  }
  if (!response.ok) throw new Error(`API login failed for ${user.email}: HTTP ${response.status} ${response.message ?? ""}`);
  return { api, context, response };
}
