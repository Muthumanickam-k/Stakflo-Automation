/**
 * Role x feature expectations.
 *
 * ROLE_PERMISSIONS mirrors `stackflo-backend/database/seeders/RoleMatrixSeeder.php` (ROLE_MATRIX).
 * Keep it in sync when that seeder changes; `tests/framework/rbac-matrix.drift.spec.ts` fails
 * when the two differ. `tests/rbac/rbac-baseline.api.spec.ts` records the live `/me` permissions.
 *
 * sq1_admin, sq1_user and the internal `auditor` role are not in the seeder: they are covered by the
 * baseline spec only until product confirms their intended permissions.
 */

import { ROLE_REGISTRY, ROLES } from "../config/roles";

export const MATRIX_ROLES = ["super_admin", "admin", "grc", "user", "viewer", "external_auditor"] as const;
export type MatrixRole = (typeof MATRIX_ROLES)[number];

const list = (s: string) => s.trim().split(/\s+/);

export const ROLE_PERMISSIONS: Record<MatrixRole, ReadonlySet<string>> = {
  super_admin: new Set(list(`
    add_risk_library assign_controls assign_risk_owner audit_report audit_users
    bulk_import_risk_scenario change_password communication_preferences compliance_flow control_scenarios_view
    create_audit create_organizations create_risk_scenario create_tasks create_users create_workforce
    delete_organizations delete_tasks delete_users delete_workforce download_evidence download_lms
    download_organizations download_policies download_tasks download_trust_center download_users
    download_vendor download_workforce edit_cyber_insurance edit_organizations edit_profile edit_risk_appetite
    edit_tasks edit_users edit_workforce evidence_master_view export_active_frameworks initial_setup
    manage_admins manage_billing manage_groups manage_msp_clients manage_responsibilities manage_sso
    manage_user_permissions manual_risk_scenario mapped_controls mapped_policies organization_info
    overview_audits overview_evidence overview_policies overview_risk overview_unified_controls
    overview_vendors policy_report pre_approved_vendor_view resend_invite_organizations resend_invite_users
    risk_report risk_treatment roles_and_permissions smtp_settings sso_setup_list sso_setup_view sync_assets
    sync_workforce tool_integration_list tool_integration_view transfer_ownership vendor_questions_view
    vendor_report view_active_frameworks view_activity_logs view_ai_governance view_all_audits
    view_all_controls view_all_evidence view_all_frameworks view_all_policies view_approval_controls
    view_approval_policies view_assets_inventory view_assets_overview view_assets_vulnerabilities
    view_audit_details view_audit_logs view_billing view_business_impact_analysis view_client_compliance
    view_dashboard view_groups view_kri_governance view_lms view_msp_clients view_organizations
    view_policy_templates view_policylibrary view_reports view_responsibilities view_risk_library
    view_risk_register view_settings view_tasks view_trust_center view_user_permissions view_users
    view_vendor_assessment view_vendor_details view_vendors view_workforce
  `)),
  admin: new Set(list(`
    add_risk_library approve_policies assign_controls assign_risk_owner audit_report audit_users
    bulk_import_risk_scenario change_password communication_preferences compliance_flow create_audit
    create_evidence create_lms create_policies create_risk_scenario create_tasks create_trust_center
    create_users create_vendor create_workforce delete_evidence delete_lms delete_policies delete_tasks
    delete_trust_center delete_users delete_vendor delete_workforce download_evidence download_lms
    download_policies download_tasks download_trust_center download_users download_vendor download_workforce
    edit_cyber_insurance edit_evidence edit_lms edit_policies edit_profile edit_risk_appetite edit_tasks
    edit_trust_center edit_users edit_vendor edit_workforce export_active_frameworks initial_setup
    manage_groups manage_responsibilities manage_user_permissions manual_risk_scenario mapped_controls
    mapped_policies organization_info overview_audits overview_evidence overview_policies overview_risk
    overview_unified_controls overview_vendors policy_report pre_approved_vendor_view publish_policies
    resend_invite_users resend_invite_vendor risk_report risk_treatment smtp_settings sso_setup_view
    sync_assets sync_workforce tool_integration_view vendor_questions_view vendor_report
    view_active_frameworks view_activity_logs view_ai_governance view_all_audits view_all_controls
    view_all_evidence view_all_frameworks view_all_policies view_approval_controls view_approval_policies
    view_assets_inventory view_assets_overview view_assets_vulnerabilities view_audit_details view_audit_logs
    view_business_impact_analysis view_dashboard view_groups view_kri_governance view_lms view_policylibrary
    view_reports view_responsibilities view_risk_library view_risk_register view_settings view_tasks
    view_trust_center view_user_permissions view_users view_vendor_assessment view_vendor_details
    view_vendors view_workforce
  `)),
  grc: new Set(list(`
    add_risk_library assign_controls assign_risk_owner audit_report audit_users bulk_import_risk_scenario
    change_password compliance_flow create_audit create_evidence create_lms create_policies
    create_risk_scenario create_tasks create_trust_center create_vendor delete_evidence delete_lms
    delete_policies delete_risk_register delete_tasks delete_trust_center delete_vendor download_evidence
    download_lms download_policies download_tasks download_trust_center download_vendor download_workforce
    edit_cyber_insurance edit_evidence edit_lms edit_policies edit_profile edit_risk_appetite
    edit_risk_register edit_tasks edit_trust_center edit_vendor export_active_frameworks initial_setup
    manual_risk_scenario mapped_controls mapped_policies organization_info overview_audits overview_evidence
    overview_policies overview_risk overview_unified_controls overview_vendors policy_report
    publish_policies resend_invite_vendor risk_report risk_treatment vendor_report view_active_frameworks
    view_ai_governance view_all_audits view_all_controls view_all_evidence view_all_frameworks
    view_all_policies view_approval_controls view_approval_policies view_assets_inventory
    view_assets_overview view_assets_vulnerabilities view_audit_details view_business_impact_analysis
    view_dashboard view_groups view_kri_governance view_lms view_policy_templates view_policylibrary
    view_reports view_responsibilities view_risk_library view_risk_register view_settings view_tasks
    view_trust_center view_users view_vendor_assessment view_vendor_details view_vendors view_workforce
  `)),
  user: new Set(list(`
    change_password create_evidence download_evidence download_tasks edit_evidence edit_profile edit_tasks
    initial_setup mapped_controls organization_info overview_evidence overview_risk overview_unified_controls
    overview_vendors risk_treatment view_active_frameworks view_all_controls view_all_evidence
    view_all_policies view_approval_controls view_dashboard view_lms view_risk_register view_tasks
    view_vendor_assessment view_vendor_details view_vendors
  `)),
  viewer: new Set(list(`
    audit_report change_password edit_profile initial_setup organization_info overview_audits
    overview_evidence overview_policies overview_risk overview_unified_controls policy_report risk_report
    vendor_report view_active_frameworks view_all_audits view_all_controls view_all_frameworks
    view_all_policies view_approval_controls view_approval_policies view_audit_details view_dashboard
    view_lms view_policy_templates view_policylibrary view_reports view_risk_register
  `)),
  external_auditor: new Set(list(`
    change_password download_evidence download_policies download_tasks edit_profile initial_setup
    organization_info overview_audits overview_evidence overview_policies overview_unified_controls
    view_all_audits view_all_controls view_all_evidence view_all_policies view_audit_details view_dashboard
    view_tasks
  `)),
};

/**
 * Backend guard on the API probe:
 *  - "permission"      -> CheckPermission: org-scoped, applies to everyone.
 *  - "user.permission" -> EnforceUserPermission: SKIPPED for platform operators (super_admin, sq1_*)
 *                         and for non-User principals (external auditors).
 */
export type ApiGuard = "permission" | "user.permission";

export interface Feature {
  key: string;
  title: string;
  /** Permission that grants read access (what the route guard and sidebar check). */
  viewPermission: string;
  /** SPA route guarded by that permission. */
  route: string;
  /** Top-level sidebar label (only for entries filtered purely by this permission). */
  sidebarLabel?: string;
  /** Read endpoint used for API-level checks, with the permissions its middleware accepts. */
  api?: { path: string; anyOf: string[]; guard: ApiGuard; params?: Record<string, string | number> };
  priority: "p0" | "p1" | "p2";
}

export const FEATURES: Feature[] = [
  { key: "dashboard", title: "Dashboard", viewPermission: "view_dashboard", route: "/dashboard", sidebarLabel: "Dashboard",
    api: { path: "/dashboard", anyOf: ["view_dashboard"], guard: "user.permission" }, priority: "p0" },
  { key: "active-frameworks", title: "Active frameworks", viewPermission: "view_active_frameworks", route: "/compliance/active-frameworks",
    api: { path: "/certifications/completed/list", anyOf: ["view_all_frameworks", "view_active_frameworks"], guard: "user.permission" }, priority: "p0" },
  { key: "controls", title: "Unified controls", viewPermission: "view_all_controls", route: "/controls/all-controls",
    api: { path: "/all-controls", anyOf: ["view_all_controls"], guard: "user.permission" }, priority: "p0" },
  { key: "policies", title: "Policies", viewPermission: "view_all_policies", route: "/policies/all-policies",
    api: { path: "/policies", anyOf: ["view_all_policies"], guard: "user.permission" }, priority: "p0" },
  { key: "evidence", title: "Evidence", viewPermission: "view_all_evidence", route: "/evidence/all-evidence",
    api: { path: "/evidences", anyOf: ["view_all_evidence"], guard: "user.permission" }, priority: "p0" },
  { key: "risk-register", title: "Risk register", viewPermission: "view_risk_register", route: "/risk/register",
    api: { path: "/risk-register/list", anyOf: ["view_risk_register"], guard: "user.permission" }, priority: "p1" },
  { key: "risk-overview", title: "Risk overview", viewPermission: "overview_risk", route: "/risk/overview",
    api: { path: "/risk-register/overview", anyOf: ["view_risk_register", "overview_risk"], guard: "user.permission" }, priority: "p1" },
  { key: "risk-library", title: "Risk library", viewPermission: "view_risk_library", route: "/risk/library",
    api: { path: "/risk-library/list", anyOf: ["view_risk_library", "add_risk_library"], guard: "user.permission" }, priority: "p1" },
  { key: "bia", title: "Business impact analysis", viewPermission: "view_business_impact_analysis", route: "/business-impact-analysis", priority: "p2" },
  { key: "kri", title: "KRI governance", viewPermission: "view_kri_governance", route: "/kri-governance", priority: "p2" },
  { key: "vendors", title: "TPRM inventory", viewPermission: "view_vendors", route: "/tprm/inventory",
    api: { path: "/vendor/list", anyOf: ["view_vendors"], guard: "user.permission" }, priority: "p0" },
  { key: "ai-governance", title: "AI governance", viewPermission: "view_ai_governance", route: "/ai-governance", sidebarLabel: "AI Governance", priority: "p2" },
  { key: "assets", title: "Assets", viewPermission: "view_assets_inventory", route: "/assets", sidebarLabel: "Assets",
    api: { path: "/get-assets", anyOf: ["view_assets_inventory", "view_assets_overview"], guard: "user.permission" }, priority: "p2" },
  { key: "tasks", title: "Tasks", viewPermission: "view_tasks", route: "/tasks/all-tasks", sidebarLabel: "Tasks",
    api: { path: "/tasks/list", anyOf: ["view_tasks"], guard: "user.permission" }, priority: "p1" },
  { key: "workforce", title: "Workforce", viewPermission: "view_workforce", route: "/employees", sidebarLabel: "Workforce",
    api: { path: "/employee/list", anyOf: ["view_workforce"], guard: "permission" }, priority: "p1" },
  { key: "reports", title: "Reports", viewPermission: "view_reports", route: "/reports", sidebarLabel: "Reports",
    api: { path: "/report/history", anyOf: ["view_reports"], guard: "user.permission" }, priority: "p1" },
  { key: "audits", title: "Audits", viewPermission: "view_all_audits", route: "/audits/active-audits", sidebarLabel: "Audits",
    api: { path: "/audits/list", anyOf: ["view_all_audits"], guard: "permission" }, priority: "p0" },
  { key: "users", title: "Users", viewPermission: "view_users", route: "/users",
    api: { path: "/user/all", anyOf: ["view_users"], guard: "permission" }, priority: "p0" },
  { key: "organizations", title: "Organizations", viewPermission: "view_organizations", route: "/organizations", sidebarLabel: "Organizations",
    api: { path: "/organization/all", anyOf: ["view_organizations"], guard: "permission" }, priority: "p0" },
  { key: "trust-center", title: "Trust center", viewPermission: "view_trust_center", route: "/trust-center", sidebarLabel: "Trust Center",
    api: { path: "/trust-center/sync-failures", anyOf: ["view_trust_center"], guard: "user.permission" }, priority: "p2" },
  { key: "lms", title: "LMS", viewPermission: "view_lms", route: "/lms-overview", sidebarLabel: "LMS",
    api: { path: "/lms/configuration", anyOf: ["view_lms"], guard: "user.permission" }, priority: "p2" },
  { key: "audit-logs", title: "Audit logs", viewPermission: "view_audit_logs", route: "/settings/audit-logs",
    api: { path: "/audit-logs", anyOf: ["view_audit_logs"], guard: "permission" }, priority: "p1" },
  { key: "activity-logs", title: "Activity logs", viewPermission: "view_activity_logs", route: "/settings/activity-logs",
    api: { path: "/activity-logs", anyOf: ["view_activity_logs"], guard: "permission" }, priority: "p1" },
];

export const PLATFORM_OPERATORS: ReadonlySet<string> = new Set(ROLES.filter((r) => ROLE_REGISTRY[r].platformOperator));

export const roleHas = (role: MatrixRole, permission: string) => ROLE_PERMISSIONS[role].has(permission);

/** Product intent from the seeded matrix: may this role read the feature? */
export const canView = (role: MatrixRole, feature: Feature) => roleHas(role, feature.viewPermission);

export interface ApiExpectation {
  allowed: boolean;
  /** Why the expectation differs from the plain matrix (shown in the report). */
  note?: string;
  /** Expectation relies on behaviour flagged for dev review (analysis §3.3 / §6). */
  suspect?: boolean;
}

/** Expected API outcome for a role calling the feature's read endpoint. */
export function expectedApi(role: MatrixRole, feature: Feature): ApiExpectation {
  const api = feature.api!;
  const byMatrix = api.anyOf.some((p) => roleHas(role, p));
  if (api.guard === "user.permission" && PLATFORM_OPERATORS.has(role) && !byMatrix) {
    return { allowed: true, note: "platform operators bypass user.permission (EnforceUserPermission)" };
  }
  if (api.guard === "user.permission" && role === "external_auditor" && !byMatrix) {
    // Intended: denied. Code: EnforceUserPermission skips non-User principals -> may be allowed.
    return { allowed: false, suspect: true, note: "external auditors may bypass user.permission (Auditor is not a User)" };
  }
  return { allowed: byMatrix };
}
