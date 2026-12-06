import type { APIRequestContext, APIResponse } from "@playwright/test";
import { acquireAuthSlot, throttleBucket } from "../auth/authThrottle";
import { env } from "../config/env";
import type { Portal } from "../config/users";

export interface ApiResult<T = any> {
  status: number;
  ok: boolean;
  /** Parsed JSON body (or raw text when the body is not JSON). */
  body: any;
  /** `body.data` unwrapped from the `{ success, message, data }` envelope. */
  data: T;
  message?: string;
  headers: Record<string, string>;
}

export interface RequestOptions {
  /** Overrides the `domain-name` header (cross-tenant tests). Pass `null` to omit it. */
  domain?: string | null;
  params?: Record<string, string | number | boolean>;
  headers?: Record<string, string>;
  /** Disable the automatic 401 -> /refresh-token -> retry. */
  noRefresh?: boolean;
  multipart?: Record<string, any>;
  timeout?: number;
}

/**
 * Thin wrapper over Playwright's APIRequestContext for the Stakflo backend.
 * Auth is the HttpOnly `access_token` cookie held by the request context (same as the SPA),
 * so the context must be created from a role's storageState or have logged in itself.
 */
export class ApiClient {
  constructor(
    readonly request: APIRequestContext,
    readonly portal: Portal = "admin",
    readonly domain: string = env.orgDomain,
  ) {}

  url(path: string): string {
    return /^https?:\/\//.test(path) ? path : `${env.apiUrl}/${path.replace(/^\/+/, "")}`;
  }

  get = <T = any>(path: string, opts?: RequestOptions) => this.send<T>("GET", path, undefined, opts);
  post = <T = any>(path: string, data?: unknown, opts?: RequestOptions) => this.send<T>("POST", path, data, opts);
  put = <T = any>(path: string, data?: unknown, opts?: RequestOptions) => this.send<T>("PUT", path, data, opts);
  patch = <T = any>(path: string, data?: unknown, opts?: RequestOptions) => this.send<T>("PATCH", path, data, opts);
  delete = <T = any>(path: string, data?: unknown, opts?: RequestOptions) => this.send<T>("DELETE", path, data, opts);

  async send<T = any>(
    method: string,
    path: string,
    data?: unknown,
    opts: RequestOptions = {},
  ): Promise<ApiResult<T>> {
    const doSend = () =>
      this.request.fetch(this.url(path), {
        method,
        headers: this.headers(opts),
        params: opts.params,
        data: opts.multipart ? undefined : (data as any),
        multipart: opts.multipart,
        timeout: opts.timeout,
        failOnStatusCode: false,
      });

    // Login/MFA/reset routes are throttled by the backend: pace each one machine-wide.
    const bucket = throttleBucket(path);
    if (bucket) await acquireAuthSlot(bucket);
    // A dropped connection ("socket hang up") on a read is retried once; writes are never repeated.
    let response = await doSend().catch(async (error) => {
      if (method !== "GET" || !/ECONNRESET|socket hang up/i.test(String(error))) throw error;
      return doSend();
    });
    if (response.status() === 401 && !opts.noRefresh && !path.includes("refresh-token")) {
      if (await this.refresh()) response = await doSend();
    }
    return ApiClient.toResult<T>(response);
  }

  /** Exchanges the refresh_token cookie for new cookies (rotates both tokens server-side). */
  async refresh(): Promise<boolean> {
    const res = await this.request.post(this.url("/refresh-token"), {
      headers: this.headers({}),
      data: { portal: this.portal },
      failOnStatusCode: false,
    });
    return res.ok();
  }

  private headers(opts: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
    const domain = opts.domain === undefined ? this.domain : opts.domain;
    if (domain) headers["domain-name"] = domain;
    return headers;
  }

  static async toResult<T>(response: APIResponse): Promise<ApiResult<T>> {
    const text = await response.text();
    let body: any = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON (downloads, HTML error pages) */
    }
    return {
      status: response.status(),
      ok: response.ok(),
      body,
      data: body && typeof body === "object" ? (body.data as T) : (undefined as T),
      message: body && typeof body === "object" ? body.message : undefined,
      headers: response.headers(),
    };
  }
}
