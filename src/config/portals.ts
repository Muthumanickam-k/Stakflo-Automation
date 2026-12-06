/**
 * Everything that differs between the login portals. Adding a portal = one entry here
 * (plus its login flow in src/auth/login.ts when it is not email + password).
 */
export interface PortalDefinition {
  loginPath: string;
  /** How the portal signs in. "email-otp" cannot be automated until a test mailbox exists. */
  flow: "password-totp" | "password" | "email-otp";
  /** Where a successful login lands. */
  landing: RegExp;
  /** Organization picker shown to users who belong to several organizations. */
  selectOrgPath: RegExp;
  /** Endpoint that answers 2xx only for a live session of this portal's guard. */
  probe: string;
}

export const PORTALS = {
  admin: {
    loginPath: "/login",
    flow: "password-totp",
    // Any in-app page: admin logins may return to a remembered deep link instead of /dashboard.
    landing: /^(?!.*\/(login|authentication|initial-setup|compliance-onboarding)\b).*$/,
    selectOrgPath: /\/select-organization$/,
    probe: "/me",
  },
  vendor: {
    loginPath: "/tprm-login",
    flow: "password",
    // /tprm-profile = first login of an unconfirmed vendor (must confirm details once).
    landing: /\/(tprm-profile|tprm-select-provider|tprm-assessment-list|tprm-assessment-questions|tprm-select-organization)/,
    selectOrgPath: /\/tprm-select-organization$/,
    probe: "/vendor/get-profile",
  },
  audit: {
    loginPath: "/auditor-login",
    flow: "password",
    landing: /\/(audits\/active-audits|auditor-select-organization)/,
    selectOrgPath: /\/auditor-select-organization$/,
    probe: "/auditor/profile",
  },
  policy: {
    loginPath: "/policy-login",
    flow: "email-otp",
    landing: /\/(policy-dashboard|policy-select-organization)/,
    selectOrgPath: /\/policy-select-organization$/,
    probe: "/employee/profile",
  },
} as const satisfies Record<string, PortalDefinition>;

export type Portal = keyof typeof PORTALS;
