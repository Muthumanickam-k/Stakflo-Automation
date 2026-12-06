import { expect, test } from "../../src/fixtures/tprm";
import { ProfileFormPage, ProviderWizardPage } from "../../src/pages/tprm/VendorPortalPages";
import { MB, sizedPdf, valid } from "../../src/tprm/fixtureFiles";

/**
 * Vendor portal forms in the browser: profile, and the Select Provider wizard
 * (trust center URL, policy documents, compliance certificates).
 * The real "start AI processing" request is mocked, so valid submissions are checked without running the AI.
 * Nothing is saved: the profile form is never submitted. One login per test (fresh vendor session).
 */
const asUpload = (f: { name: string; mimeType: string; buffer: Buffer }) => f;

test.describe("TPRM vendor portal forms (UI) @tprm @forms", () => {
  test("TPRM-FORM-UI-001 profile form blocks invalid values and cleans input as the vendor types @p1 @negative", async ({ vendorSession }) => {
    const { page } = vendorSession;
    const profile = await new ProfileFormPage(page).open();
    const original = await profile.organizationName.inputValue();

    await test.step("organization name: empty, leading dash and 1 character disable Update", async () => {
      for (const bad of ["", "-starts with dash", "A"]) {
        await profile.type(profile.organizationName, bad);
        await expect.soft(profile.update, `"${bad}"`).toBeDisabled();
      }
      await profile.type(profile.organizationName, `${original} `);
      await expect.soft(profile.update, "a valid name enables Update again").toBeEnabled();
      await profile.type(profile.organizationName, original);
    });

    await test.step("representative name: letters only, 3 to 50 characters", async () => {
      await profile.contactName.fill("John Doe 123!@#");
      await expect.soft(profile.contactName, "digits and symbols are dropped as you type").toHaveValue(/^John Doe\s*$/);
      await profile.type(profile.contactName, "Jo");
      await expect.soft(profile.update, "2 characters").toBeDisabled();
      await profile.contactName.fill("R".repeat(60));
      await expect.soft(profile.contactName, "input stops at 50").toHaveValue("R".repeat(50));
    });

    await test.step("website: must be a real web address", async () => {
      await profile.contactName.fill("Valid Contact");
      for (const bad of ["not a url", "sd d.com", "ftp://example.com", "http://", ""]) {
        await profile.type(profile.website, bad);
        await expect.soft(profile.update, `"${bad}"`).toBeDisabled();
      }
    });

    await test.step("phone: digits only, at most 15", async () => {
      await profile.phone.fill("12ab-34 56");
      await expect.soft(profile.phone).toHaveValue("123456");
      await profile.phone.fill("1234567890123456789");
      await expect.soft(profile.phone).toHaveValue("123456789012345");
    });
  });

  test("TPRM-FORM-UI-002 profile form explains why a field is invalid @p1 @negative @suspect", async ({ vendorSession }) => {
    // The text inputs have no onBlur, so Formik never marks them "touched" and the error text is never rendered;
    // Update is disabled while invalid, so a vendor cannot even submit to reveal it. Expected to fail until fixed.
    const { page } = vendorSession;
    const profile = await new ProfileFormPage(page).open();

    await profile.type(profile.organizationName, "");
    await expect.soft(profile.message("Organization name is required"), "organization name").toBeVisible();
    await profile.type(profile.contactName, "Jo");
    await expect.soft(profile.message("Representative Name must be at least 3 characters"), "representative name").toBeVisible();
    await profile.type(profile.website, "not a url");
    await expect.soft(profile.message("Enter a valid website name / url"), "website").toBeVisible();
  });

  test("TPRM-FORM-UI-002b phone numbers the server will refuse are caught in the form @p1 @negative @suspect", async ({ vendorSession }) => {
    // Form accepts 1-15 digits but the API requires 7-15 digits (min:7), so "123" passes the form
    // and fails on the server. The form should block it. Never submitted here.
    const { page } = vendorSession;
    const profile = await new ProfileFormPage(page).open();
    await profile.type(profile.phone, "123");
    await expect(profile.update, "Update should be blocked for a 3-digit phone").toBeDisabled();
  });

  test("TPRM-FORM-UI-003 trust center URL is validated before it is sent @p0", async ({ vendorSession }) => {
    const { page } = vendorSession;
    const wizard = await new ProviderWizardPage(page).open();
    const process = await wizard.mockProcess();
    await wizard.start("Trust Center");

    await test.step("empty: Submit is disabled", async () => {
      await expect(wizard.submit).toBeDisabled();
    });

    const rejected: [string, string][] = [
      ["http://example.com", "URL must start with https://"],
      ["not a url", "Enter a valid trust center URL"],
      ["sd d.com", "Enter a valid trust center URL"],
      ["ftp://example.com", "Enter a valid trust center URL"],
      ["https://", "Enter a valid trust center URL"],
      ["javascript:alert(1)", "Enter a valid trust center URL"],
    ];
    for (const [url, message] of rejected) {
      await test.step(`"${url}" -> ${message}`, async () => {
        await wizard.trustCenterUrl.fill(url);
        await wizard.submit.click();
        await expect.soft(wizard.message(message), url).toBeVisible();
      });
    }
    expect(process.body(), "nothing was sent for invalid URLs").toBeNull();

    await test.step("a bare domain is accepted and sent as https://", async () => {
      await wizard.trustCenterUrl.fill("example.com");
      const request = page.waitForRequest((r) => r.url().includes("/vendor/llm-process/process"));
      await wizard.submit.click();
      await request;
      expect(process.body()).toContain('name="trustcenter_url"');
      expect(process.body()).toContain("https://example.com");
      expect(process.body()).toContain("trustcenter");
    });
  });

  test("TPRM-FORM-UI-004 policy documents are validated (type, size, count, duplicates) @p0 @edge", async ({ vendorSession }) => {
    test.setTimeout(180_000);
    const { page } = vendorSession;
    const wizard = await new ProviderWizardPage(page).open();
    const process = await wizard.mockProcess();
    await wizard.start("Policy and related documents");

    await test.step("empty: Submit is disabled", async () => {
      await expect(wizard.submit).toBeDisabled();
    });

    await test.step("input only offers PDF, DOC and DOCX", async () => {
      await expect(wizard.policyFiles).toHaveAttribute("accept", ".pdf,.doc,.docx");
    });

    await test.step(".exe and .txt are refused", async () => {
      await wizard.policyFiles.setInputFiles([{ name: "setup.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ") }]);
      await expect.soft(wizard.message("Only PDF, DOC, DOCX are allowed")).toBeVisible();
      await wizard.policyFiles.setInputFiles([asUpload(valid.txt("notes.txt"))]);
      await expect.soft(wizard.message("Only PDF, DOC, DOCX are allowed")).toBeVisible();
      await expect.soft(wizard.submit).toBeDisabled();
    });

    await test.step("a file over 24 MB is refused", async () => {
      await wizard.policyFiles.setInputFiles([asUpload(sizedPdf("huge.pdf", 24 * MB + 1))]);
      await expect.soft(wizard.message("File size must be less than 24MB")).toBeVisible();
      await expect.soft(wizard.submit).toBeDisabled();
    });

    await test.step("a valid PDF is added; selecting it again is flagged as a duplicate", async () => {
      await wizard.policyFiles.setInputFiles([asUpload(valid.pdf("security-policy.pdf"))]);
      await expect.soft(wizard.message("1/10 files selected")).toBeVisible();
      await expect.soft(page.getByText("security-policy.pdf", { exact: true })).toBeVisible();
      await wizard.policyFiles.setInputFiles([asUpload(valid.pdf("security-policy.pdf"))]);
      await expect.soft(wizard.message("This file is already selected.")).toBeVisible();
    });

    await test.step("a mixed selection keeps the valid file and reports the skipped one", async () => {
      await wizard.policyFiles.setInputFiles([asUpload(valid.pdf("access-policy.pdf")), { name: "run.sh", mimeType: "text/x-shellscript", buffer: Buffer.from("#!/bin/sh") }]);
      await expect.soft(wizard.message("Only PDF, DOC, DOCX are allowed. Invalid files were skipped.")).toBeVisible();
      await expect.soft(wizard.message("2/10 files selected")).toBeVisible();
    });

    await test.step("more than 10 files: only the first 10 are kept", async () => {
      const more = Array.from({ length: 11 }, (_, i) => asUpload(valid.pdf(`extra-${i + 1}.pdf`)));
      await wizard.policyFiles.setInputFiles(more);
      await expect.soft(wizard.message(/Maximum 10 files allowed/)).toBeVisible();
      await expect.soft(wizard.message("10/10 files selected")).toBeVisible();
      await expect.soft(wizard.policyFiles, "input is disabled at 10 files").toBeDisabled();
    });

    await test.step("a file can be removed", async () => {
      await page.getByText("security-policy.pdf", { exact: true }).locator("svg").click();
      await expect.soft(wizard.message("9/10 files selected")).toBeVisible();
    });

    await test.step("Submit sends the selected policy documents", async () => {
      const request = page.waitForRequest((r) => r.url().includes("/vendor/llm-process/process"));
      await wizard.submit.click();
      await request;
      expect(process.body()).toContain('name="policy_documents[0]"');
      expect(process.body()).toContain('name="policy_documents[8]"');
      expect(process.body(), "the removed file is not sent").not.toContain("security-policy.pdf");
    });
  });

  test("TPRM-FORM-UI-005 compliance certificate rows are validated @p0 @negative", async ({ vendorSession }) => {
    const { page } = vendorSession;
    const wizard = await new ProviderWizardPage(page).open();
    const process = await wizard.mockProcess();
    await wizard.start("Compliance Framework");

    await test.step("empty row: every field is required", async () => {
      await wizard.submit.click();
      await expect.soft(wizard.message("Framework is required")).toBeVisible();
      await expect.soft(wizard.message("Date is required")).toBeVisible();
      await expect.soft(wizard.message("Issued By is required")).toBeVisible();
      await expect.soft(wizard.message(/at least one document/i).first()).toBeVisible();
    });

    await test.step("input only offers PDF, DOC and DOCX", async () => {
      await expect(wizard.certificateFile).toHaveAttribute("accept", ".pdf,.doc,.docx");
    });

    await test.step("wrong file type is refused", async () => {
      await wizard.certificateFile.setInputFiles([asUpload(valid.txt("certificate.txt"))]);
      await wizard.submit.click();
      await expect.soft(wizard.message("Only PDF, DOC, DOCX are allowed")).toBeVisible();
    });

    await test.step("file over 24 MB is refused", async () => {
      await wizard.certificateFile.setInputFiles([asUpload(sizedPdf("huge-cert.pdf", 24 * MB + 1))]);
      await wizard.submit.click();
      await expect.soft(wizard.message("File size must be less than 24MB")).toBeVisible();
    });

    expect(process.body(), "nothing was sent for an invalid certificate").toBeNull();
  });
});
