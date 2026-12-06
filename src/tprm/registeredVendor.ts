import { expect } from "@playwright/test";
import type { ApiClient } from "../api/ApiClient";
import { apiLogin, type ApiSession } from "../auth/apiAuth";
import { env } from "../config/env";
import type { TestUser } from "../config/users";
import type { Cleanup } from "../fixtures/cleanup";
import { deleteMailFor, mailAlias, waitForMailLink } from "../mail/mailbox";
import { strongPassword, uniqueName } from "../utils/data";
import { buildPayload, TPRM, type VendorPayload } from "./tprmData";
import { VendorPortalApi, type VendorAdminApi, type VendorListItem } from "./VendorApi";

export const INVITE_LINK = /\/vendor\/verify-link\?_token=/;
export const RESET_LINK = /\/vendor-reset-password\/verify-link\?_token=/;
export const tokenOf = (link: string) => new URL(link).searchParams.get("_token")!;

export const vendorUser = (email: string, password: string): TestUser => ({
  role: "vendor",
  portal: "vendor",
  email,
  password,
  orgDomain: env.orgDomain,
});

export interface InvitedVendor {
  email: string;
  payload: VendorPayload;
  vendor: VendorListItem;
  link: string;
}

/** A new vendor on a mailbox alias, with the invite link from the email. Removed with its mail in cleanup. */
export async function inviteVendor(admin: VendorAdminApi, cleanup: Cleanup, label: string): Promise<InvitedVendor> {
  const name = uniqueName(`vendor-${label}`);
  const email = mailAlias(name.toLowerCase());
  const payload = await buildPayload(admin.api, TPRM.anchorVendor, { business_name: name, email });
  cleanup.add(`delete mail for ${email}`, () => deleteMailFor(email));
  cleanup.add(`remove vendor ${email}`, () => admin.removeIfPresent(email));
  const vendor = await admin.createAndFind(payload);
  return { email, payload, vendor, link: await waitForMailLink(email, INVITE_LINK) };
}

export const completeInvite = (anonApi: ApiClient, token: string, password: string) =>
  anonApi.post("/vendor/register/complete", { token, name: "E2E Vendor", password, password_confirmation: password }, { noRefresh: true });

/** Invites and registers a vendor through the API, returning their password. */
export async function registerVendor(admin: VendorAdminApi, anonApi: ApiClient, cleanup: Cleanup, label: string) {
  const invited = await inviteVendor(admin, cleanup, label);
  const password = strongPassword();
  const res = await completeInvite(anonApi, tokenOf(invited.link), password);
  expect(res.status, `register: ${res.message}`).toBe(200);
  return { ...invited, password };
}

export async function signInVendor(email: string, password: string, cleanup: Cleanup): Promise<ApiSession & { portal: VendorPortalApi }> {
  const session = await apiLogin(vendorUser(email, password));
  cleanup.add(`close vendor session ${email}`, () => session.context.dispose());
  return { ...session, portal: new VendorPortalApi(session.api) };
}
