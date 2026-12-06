import { expect, test } from "../../src/fixtures/tprm";
import { uniqueName } from "../../src/utils/data";

/** Bulk import (temp preview only, never finalised), custom question upload and pre-approved vendors. */
const HEADERS = "Business Name,Poc name,Website Name / URL,category,sub category,Email,Country (Origin),Country (Operations),Data Exposure";
const csv = (name: string, text: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

test.describe("TPRM import, questions and pre-approved vendors @tprm", () => {
  test("TPRM-IMP-001 bulk import validates the file and accepts the documented columns @p1", async ({ vendorAdmin, cleanup }) => {
    // Bulk import is out of scope for now. Remove this line to run it again.
    test.fixme(true, "Bulk import ignored for now");
    const api = vendorAdmin.api;
    const upload = (file: ReturnType<typeof csv>) => api.post("/vendor/bulk-import", undefined, { multipart: { file } });

    await test.step("wrong file type and wrong columns are refused", async () => {
      const exe = await upload({ name: "vendors.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ") });
      expect.soft(exe.status, `exe: ${exe.message}`).toBe(422);
      const wrong = await upload(csv("wrong.csv", "a,b,c\n1,2,3\n"));
      expect.soft(wrong.ok, `wrong columns: ${wrong.status} ${wrong.message}`).toBe(false);
    });

    await test.step("a file with the expected columns reaches the preview", async () => {
      const name = uniqueName("import");
      cleanup.add("delete preview rows", async () => {
        const rows = (await api.get("/vendor/preview-temp")).data ?? [];
        for (const row of rows.filter((r: any) => r.business_name === name)) await api.delete(`/temp-vendor/${row.id}`);
      });
      const res = await upload(csv("vendors.csv", `${HEADERS}\n${name},E2E POC,https://example.com,IT & Technology,,${name}@example.com,India,India,medium\n`));
      expect(res.status, `import: ${res.message} ${JSON.stringify(res.body?.errors ?? {})}`).toBe(200);
      expect(JSON.stringify((await api.get("/vendor/preview-temp")).body)).toContain(name);
    });
  });

  test("TPRM-QB-001 custom question upload refuses files that are not spreadsheets @p1 @negative", async ({ vendorAdmin }) => {
    for (const file of [csv("q.csv", "a,b\n"), { name: "q.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ") }]) {
      const res = await vendorAdmin.api.post("/vendor/questions/import", undefined, { multipart: { file } });
      expect.soft(res.status, `${file.name}: ${res.message}`).toBe(422);
    }
    expect((await vendorAdmin.api.get("/vendor/get-temp-questions")).status).toBe(200);
  });

  test("TPRM-PA-001 pre-approved vendors: list loads, unknown and empty input is refused @p1", async ({ vendorAdmin, anonApi }) => {
    // Pre-approved vendors are out of scope for now. Remove this line to run it again.
    test.fixme(true, "Pre-approved vendors ignored for now");
    expect((await vendorAdmin.api.get("/pre-approved-vendor/list")).status).toBe(200);
    const unknown = await vendorAdmin.api.post("/add-pre-approved-vendor", { vendor_id: "00000000-0000-4000-8000-000000000000" });
    expect.soft(unknown.status, unknown.message).toBe(422);
    const empty = await vendorAdmin.api.post("/add-pre-approved-vendor", {});
    expect.soft(empty.status, empty.message).toBe(422);
    expect.soft((await anonApi.get("/pre-approved-vendor/list", { noRefresh: true })).status, "signed out").toBe(401);
  });
});
