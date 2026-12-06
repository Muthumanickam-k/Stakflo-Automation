import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

/**
 * Reads the dedicated test Gmail account over IMAP (TEST_MAIL_USER / TEST_MAIL_APP_PASSWORD).
 * Every invitee gets its own "+" alias, so mail for one test never matches another.
 */
const user = () => process.env.TEST_MAIL_USER?.trim() ?? "";
const password = () => process.env.TEST_MAIL_APP_PASSWORD?.replace(/\s+/g, "") ?? "";

export const mailboxConfigured = () => !!user() && !!password();

export function mailAlias(tag: string): string {
  const [local, domain] = user().split("@");
  return `${local}+${tag}@${domain}`.toLowerCase();
}

/** Gmail files automated mail under Spam now and then, so both are searched. */
const FOLDERS = ["INBOX", "[Gmail]/Spam"];

async function withMailbox<T>(fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: user(), pass: password() }, logger: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

/** Waits for a mail to `to` containing a link that matches `pattern`, and returns that link. */
export async function waitForMailLink(to: string, pattern: RegExp, timeoutMs = 3 * 60_000, exclude: string[] = []): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const link = await withMailbox(async (client) => {
      for (const folder of FOLDERS) {
        const lock = await client.getMailboxLock(folder);
        try {
          const ids = (await client.search({ to }, { uid: true })) || [];
          for (const uid of [...ids].reverse()) {
            const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
            if (!message || !message.source) continue;
            const mail = await simpleParser(message.source);
            const body = `${mail.html || ""}\n${mail.text || ""}`.replace(/&amp;/g, "&");
            const found = body.match(/https?:\/\/[^\s"'<>)]+/g)?.find((url) => pattern.test(url) && !exclude.includes(url));
            if (found) return found;
          }
        } finally {
          lock.release();
        }
      }
      return null;
    });
    if (link) return link;
    if (Date.now() > deadline) throw new Error(`No mail with a link matching ${pattern} reached ${to} within ${timeoutMs / 1000}s.`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}

/** Moves every mail addressed to `to` to the trash (teardown). */
export async function deleteMailFor(to: string): Promise<void> {
  await withMailbox(async (client) => {
    for (const folder of FOLDERS) {
      const lock = await client.getMailboxLock(folder);
      try {
        const ids = (await client.search({ to }, { uid: true })) || [];
        if (ids.length) await client.messageMove(ids, "[Gmail]/Trash", { uid: true });
      } finally {
        lock.release();
      }
    }
  });
}

/**
 * Waits for a mail to `to`, sent after `since`, whose subject matches `subject`, and returns the six-digit code in it
 * (a login OTP). Only mail newer than `since` counts, so an older code is never returned; `exclude` skips used codes.
 * The code is the standalone six-digit text of the mail body (style rules and colour codes are ignored).
 */
export async function waitForMailCode(
  to: string,
  since: Date,
  subject: RegExp = /verification code|login code|one.time/i,
  timeoutMs = 3 * 60_000,
  exclude: string[] = [],
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  const earliest = since.getTime() - 5_000;
  for (;;) {
    const code = await withMailbox(async (client) => {
      let newest: { at: number; code: string } | null = null;
      for (const folder of FOLDERS) {
        const lock = await client.getMailboxLock(folder);
        try {
          const ids = (await client.search({ to, since: new Date(since.getTime() - 86_400_000) }, { uid: true })) || [];
          for (const uid of [...ids].reverse().slice(0, 10)) {
            const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
            if (!message || !message.source) continue;
            const mail = await simpleParser(message.source);
            const at = mail.date?.getTime() ?? 0;
            if (at < earliest || !subject.test(mail.subject ?? "")) continue;
            const html = (mail.html || "").toString().replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ");
            // The code is normally a text node of its own: ">123456<". Fall back to any six-digit run in the visible text.
            const nodes = [...html.matchAll(/>\s*(\d{6})\s*</g)].map((m) => m[1]);
            const plain = `${mail.text || ""} ${html.replace(/<[^>]+>/g, " ")}`;
            const loose = [...plain.matchAll(/(?<!\d)(\d{6})(?!\d)/g)].map((m) => m[1]);
            const found = [...nodes, ...loose].find((c) => !exclude.includes(c));
            if (found && (!newest || at > newest.at)) newest = { at, code: found };
          }
        } finally {
          lock.release();
        }
      }
      return newest?.code ?? null;
    });
    if (code) return code;
    if (Date.now() > deadline) throw new Error(`No mail (subject ${subject}) with a six-digit code reached ${to} within ${timeoutMs / 1000}s.`);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
}
