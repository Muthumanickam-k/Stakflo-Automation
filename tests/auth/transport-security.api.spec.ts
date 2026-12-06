import { env } from "../../src/config/env";
import { expect, test } from "../../src/fixtures/test";

/** Browser protections a compliance product is expected to send on its sign-in surface. */
test("AUTH-033 sign-in pages are served over HTTPS with security headers @auth @security @api @p1", async ({ request }) => {
  expect(env.baseUrl, "BASE_URL").toMatch(/^https:/);
  for (const [name, url] of [["app", `${env.baseUrl}/login`], ["api", `${env.apiUrl}/me`]]) {
    await test.step(name, async () => {
      const headers = (await request.get(url, { failOnStatusCode: false })).headers();
      expect.soft(headers["strict-transport-security"] ?? "", `${name}: HSTS`).toMatch(/max-age=\d{7,}/);
      expect.soft(headers["x-content-type-options"] ?? "", `${name}: nosniff`).toContain("nosniff");
      const framing = `${headers["x-frame-options"] ?? ""} ${headers["content-security-policy"] ?? ""}`;
      expect.soft(framing, `${name}: clickjacking protection`).toMatch(/deny|sameorigin|frame-ancestors/i);
      expect.soft(headers["x-powered-by"], `${name}: no technology banner`).toBeUndefined();
    });
  }
});

test("AUTH-034 CORS does not trust a foreign origin @auth @security @api @p0 @negative", async ({ request }) => {
  const res = await request.fetch(`${env.apiUrl}/login`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    failOnStatusCode: false,
  });
  expect(["https://evil.example", "*"]).not.toContain(res.headers()["access-control-allow-origin"]);
});
