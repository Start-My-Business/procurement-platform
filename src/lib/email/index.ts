// Sending email. One interface with two implementations:
//   - Resend, when RESEND_API_KEY is set (called over HTTP; no extra package)
//   - log-only otherwise: the email is written to the server log and kept in an in-memory
//     outbox that staff can read at /staff/outbox (demo mode and local development).
// Sign-in links are sent by Supabase Auth, not through here.
import "server-only";
import { env, isEmailEnabled } from "@/lib/env";

export type Email = { to: string; subject: string; text: string; tag: string };
export type SentEmail = Email & { id: string; at: string; via: "resend" | "log"; error?: string };

export interface EmailSender {
  readonly via: SentEmail["via"];
  send(email: Email): Promise<SentEmail>;
}

const OUTBOX_SIZE = 50;
const g = globalThis as unknown as { __smbOutbox?: SentEmail[] };
const outbox = () => (g.__smbOutbox ??= []);

/** Emails "sent" in log-only mode, newest first. Empty when a real provider is set up. */
export const listOutbox = (): SentEmail[] => [...outbox()];

const logSender: EmailSender = {
  via: "log",
  async send(email) {
    const sent: SentEmail = { ...email, id: crypto.randomUUID(), at: new Date().toISOString(), via: "log" };
    outbox().unshift(sent);
    outbox().splice(OUTBOX_SIZE);
    console.info(`[email:log] to=${email.to} subject="${email.subject}"`);
    return sent;
  },
};

function resendSender(apiKey: string, from: string): EmailSender {
  return {
    via: "resend",
    async send(email) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text, tags: [{ name: "type", value: email.tag }] }),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}`);
      const { id } = (await res.json()) as { id: string };
      return { ...email, id, at: new Date().toISOString(), via: "resend" };
    },
  };
}

export const emailSender = (): EmailSender => (isEmailEnabled ? resendSender(env.resendKey, env.emailFrom) : logSender);

/** Sends an email. Never throws: a failed email mustn't break the action that triggered it. */
export async function sendEmail(email: Email): Promise<SentEmail> {
  try {
    return await emailSender().send(email);
  } catch (e) {
    console.error(`[email] failed to send "${email.tag}" to ${email.to}:`, e);
    return { ...email, id: "", at: new Date().toISOString(), via: emailSender().via, error: e instanceof Error ? e.message : "Failed" };
  }
}
