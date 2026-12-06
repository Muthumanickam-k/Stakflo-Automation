import fs from "node:fs";
import path from "node:path";

/** The title written into the sample .doc files; every occurrence is replaced with the real title. */
const PLACEHOLDER = "e2e-0000000000-w0-policy-0000";
const DIR = path.resolve(__dirname, "../../test-data/policy");

/** The name the sample file names as owner and approver (see test-data/policy). */
export const DOC_PERSON = "Muthumanickam.K";

/**
 * A legacy Word (.doc) sample, made with Word. The .doc format is binary and cannot be built here, so the
 * title is swapped in the bytes. The title must have the same length as the placeholder (29 characters,
 * the `uniqueName("policy")` form) so the file stays valid.
 */
export function policyDoc(title: string, withPeople: boolean) {
  if (title.length !== PLACEHOLDER.length) {
    throw new Error(`A .doc title must be ${PLACEHOLDER.length} characters (got ${title.length}: "${title}")`);
  }
  const buffer = Buffer.from(fs.readFileSync(path.join(DIR, withPeople ? "e2e-policy.doc" : "e2e-policy-no-people.doc")));
  const needle = Buffer.from(PLACEHOLDER, "latin1");
  const replacement = Buffer.from(title, "latin1");
  let replaced = 0;
  for (let at = buffer.indexOf(needle); at >= 0; at = buffer.indexOf(needle, at + needle.length)) {
    replacement.copy(buffer, at);
    replaced++;
  }
  if (!replaced) throw new Error("The title placeholder was not found in the sample .doc file");
  return { name: "e2e-policy.doc", mimeType: "application/msword", buffer };
}
