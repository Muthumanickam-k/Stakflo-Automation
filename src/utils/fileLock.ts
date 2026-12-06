import * as fs from "node:fs";
import * as path from "node:path";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface LockOptions {
  /** A lock older than this is assumed to belong to a crashed process and is taken over. */
  staleMs?: number;
  /** Give up waiting after this long. */
  timeoutMs?: number;
}

/**
 * Cross-process mutex backed by an exclusive lock file. Returns the release function.
 * Used to serialise tests (across Playwright workers) that mutate one shared entity.
 */
export async function acquireFileLock(file: string, { staleMs = 10 * 60_000, timeoutMs = 20 * 60_000 }: LockOptions = {}): Promise<() => void> {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const started = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}`);
      fs.closeSync(fd);
      return () => fs.rmSync(file, { force: true });
    } catch (error: any) {
      if (error?.code !== "EEXIST") throw error;
      try {
        if (Date.now() - fs.statSync(file).mtimeMs > staleMs) fs.rmSync(file, { force: true });
      } catch {
        /* lock released meanwhile */
      }
      if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for lock ${path.basename(file)}.`);
      await sleep(500 + Math.random() * 500);
    }
  }
}
