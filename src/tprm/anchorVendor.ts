import { findUser } from "../config/users";
import { buildPayload, readState, TPRM, writeState } from "./tprmData";
import type { VendorAdminApi, VendorListItem } from "./VendorApi";

export interface AnchorVendor {
  vendor: VendorListItem;
  assessmentId: string;
  /** True once the invite was accepted (vendor detail status "active"). */
  registered: boolean;
  created: boolean;
}

/**
 * Returns the long-lived anchor vendor (test-data/tprm/vendors.json -> anchorVendor), creating it
 * on first use. Idempotent: the vendor is looked up by email, so state files are a cache, not a
 * source of truth. Never deletes anything.
 */
export async function ensureAnchorVendor(admin: VendorAdminApi): Promise<AnchorVendor> {
  const t = TPRM.anchorVendor;
  let vendor = await admin.findByEmail(t.email);
  let created = false;
  if (!vendor) {
    vendor = await admin.createAndFind(await buildPayload(admin.api, t));
    created = true;
  }
  const assessment = await admin.latestAssessment(vendor.id);
  writeState({
    anchorVendorId: vendor.id,
    anchorAssessmentId: assessment.id,
    anchorEmail: t.email,
    ...(created ? { createdAt: new Date().toISOString() } : {}),
  });
  return {
    vendor,
    assessmentId: assessment.id,
    registered: vendor.details?.status === "active",
    created,
  };
}

/** Why vendor-portal specs cannot run yet, or null when they can. */
export function anchorBlocker(anchor: AnchorVendor | null): string | null {
  const vendorUser = findUser("vendor");
  if (!vendorUser) return "USER_VENDOR_EMAIL / USER_VENDOR_PASSWORD are not set in the env file.";
  if (vendorUser.email.toLowerCase() !== TPRM.anchorVendor.email.toLowerCase()) {
    return `USER_VENDOR_EMAIL (${vendorUser.email}) must be the anchor vendor ${TPRM.anchorVendor.email}.`;
  }
  if (!anchor) return "Anchor vendor not available.";
  if (!anchor.registered) {
    return (
      `Anchor vendor ${TPRM.anchorVendor.email} has not accepted the invite yet (status "${anchor.vendor.details?.status}"). ` +
      "Open the invite email, follow the link and set the password from USER_VENDOR_PASSWORD."
    );
  }
  return null;
}

export const anchorState = readState;

let cached: Promise<AnchorVendor> | null = null;

/** `ensureAnchorVendor` once per worker process (the anchor never changes identity within a run). */
export function anchorOnce(admin: VendorAdminApi): Promise<AnchorVendor> {
  cached ??= ensureAnchorVendor(admin).catch((e) => {
    cached = null;
    throw e;
  });
  return cached;
}
