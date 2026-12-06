import { RiskRegisterPage } from "../pages/risk/RiskRegisterPage";
import { RiskApi, type NewRisk } from "../risk/RiskApi";
import { expect, test as base } from "./test";

type RiskFixtures = {
  risks: RiskApi;
  /** Removes a scenario by name after the test (also if it was never created). */
  removeAfter: (name: string) => void;
  /** An open scenario created through the API before the test and removed afterwards. */
  risk: NewRisk & { id: string; riskId: string };
  riskPage: RiskRegisterPage;
};

export const test = base.extend<RiskFixtures>({
  role: "admin",
  risks: async ({ api }, use) => use(new RiskApi(api)),
  removeAfter: async ({ risks, cleanup }, use) => {
    await use((name) => cleanup.add(`remove risk ${name}`, () => risks.removeByName(name)));
  },
  risk: async ({ risks, removeAfter }, use) => {
    const input = await risks.newRisk();
    removeAfter(input.name);
    const res = await risks.create(input);
    expect(res.ok, `create risk: ${res.status} ${res.message} ${JSON.stringify(res.body?.errors ?? {})}`).toBe(true);
    await use({ ...input, id: res.data.id, riskId: res.data.risk_id });
  },
  riskPage: async ({ page }, use) => use(new RiskRegisterPage(page)),
});

export { expect };
