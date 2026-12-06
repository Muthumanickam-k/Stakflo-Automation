/**
 * Per-test teardown registry. Register the inverse of every create right after it succeeds:
 *
 *   const vendor = await vendors.create(...);
 *   cleanup.add(`delete vendor ${vendor.id}`, () => vendors.remove(vendor.id));
 *
 * Steps run in reverse order after the test, even when it failed; a failing step does not stop the others.
 */
export class Cleanup {
  private readonly steps: { label: string; fn: () => Promise<unknown> }[] = [];

  add(label: string, fn: () => Promise<unknown>): void {
    this.steps.push({ label, fn });
  }

  async run(): Promise<Error[]> {
    const errors: Error[] = [];
    for (const { label, fn } of this.steps.reverse()) {
      try {
        await fn();
      } catch (error) {
        errors.push(new Error(`cleanup "${label}" failed: ${(error as Error)?.message ?? error}`));
      }
    }
    this.steps.length = 0;
    return errors;
  }
}
