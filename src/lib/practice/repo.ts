import "server-only";
// Data for the accountant portal. A Supabase implementation (below) and a demo one
// (demo-store.ts) that applies the same rules. In Supabase, row-level security and the functions
// in supabase/migrations/20261217000000_accountant_portal.sql enforce them.
import { createHash } from "node:crypto";
import { toPayload, type NewAudit } from "@/lib/audit/repo";
import { isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { demoAccountantInvites, demoInvite, demoPractice, demoStaffPractices } from "./demo-store";
import type { InviteFinding, PracticeClient, ReferralTotals } from "./domain";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export type NewClient = {
  name: string;
  companyNumber: string | null;
  contactName: string | null;
  contactEmail: string | null;
  website: string | null;
  chName: string | null;
  chStatus: string | null;
  chSample: boolean;
};
export type ClientDetail = PracticeClient & {
  consents: { granted: boolean; at: string; version: string }[];
  auditDetail: { summary: string; company: string; findings: (InviteFinding & { pillar: string })[] } | null;
};
export type ClientReferral = ReferralTotals & { clientId: string };

/** A practice member's view of their own practice. */
export interface PracticeRepo {
  listClients(): Promise<PracticeClient[]>;
  getClient(id: string): Promise<ClientDetail | null>;
  /** Of these company numbers, the ones another practice already holds. */
  heldElsewhere(numbers: string[]): Promise<Set<string>>;
  addClients(rows: NewClient[]): Promise<number>;
  removeClient(id: string): Promise<void>;
  /** A fresh link for the client (the last one stops working). */
  askConsent(id: string, linkHash: string): Promise<void>;
  /** Refused unless the client's own latest answer is yes. */
  saveAudit(id: string, audit: NewAudit): Promise<void>;
  sendResults(id: string, linkHash: string): Promise<void>;
  /** Clients who joined and whose consent stands. */
  referrals(): Promise<ClientReferral[]>;
}

/** What the client's own link shows. No account needed. */
export type InviteView = {
  client: string;
  practice: string;
  consent: { granted: boolean; at: string } | null;
  joined: boolean;
  results: {
    at: string;
    overall: number | null;
    coverage: number;
    sample: boolean;
    company: string;
    summary: string;
    findings: InviteFinding[];
  } | null;
};
export interface InviteRepo {
  view(token: string): Promise<InviteView | null>;
  consent(token: string, granted: boolean, wording: string, version: string): Promise<void>;
  /** The client's new business: credited to the practice, health check moved in. */
  claim(token: string, session: Session): Promise<{ moved: boolean; practice: string }>;
}

export type AccountantInviteView = { practice: string; email: string; expired: boolean; accepted: boolean };
export interface AccountantInviteRepo {
  view(token: string): Promise<AccountantInviteView | null>;
  /** Signed in: join the practice. Returns its id. */
  accept(token: string, session: Session): Promise<string>;
}

export type StaffPracticeRow = {
  id: string;
  name: string;
  createdAt: string;
  accountants: string[];
  pending: { email: string; expired: boolean; createdAt: string }[];
  clients: number;
  consented: number;
  checked: number;
  joined: number;
  referred: ReferralTotals;
};
export interface StaffPracticeRepo {
  /** B6: whether practices may be added on the live site. Always true in demo mode. */
  signedOff(): Promise<boolean>;
  list(): Promise<StaffPracticeRow[]>;
  addPractice(name: string, email: string, linkHash: string): Promise<string>;
  inviteAccountant(practiceId: string, email: string, linkHash: string): Promise<void>;
}

export async function getPracticeRepo(session: Session): Promise<PracticeRepo> {
  if (session.orgType !== "practice") throw new ActionError("Accountants only.");
  return isDemoMode ? demoPractice(session) : supabasePractice(session);
}
export async function getInviteRepo(): Promise<InviteRepo> {
  return isDemoMode ? demoInvite() : supabaseInvite();
}
export async function getAccountantInviteRepo(): Promise<AccountantInviteRepo> {
  return isDemoMode ? demoAccountantInvites() : supabaseAccountantInvites();
}
export async function getStaffPracticeRepo(session: Session): Promise<StaffPracticeRepo> {
  if (!session.isStaff) throw new ActionError("Staff only.");
  return isDemoMode ? demoStaffPractices(session) : supabaseStaff();
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;
type DbError = { message: string; code?: string } | null;

function check<T>(res: { data: T; error: DbError }): T {
  if (!res.error) return res.data;
  if (res.error.code === "P0001" || res.error.code === "42501") throw new ActionError(res.error.message.replace(/\.?$/, "."));
  if (res.error.code === "23505") throw new ActionError("That client is already on your list.");
  console.error("practice db error", res.error);
  throw new Error(res.error.message);
}

const CLIENT_COLS =
  "id, name, company_number, contact_name, contact_email, website, ch_name, ch_status, ch_sample, elsewhere, created_at, consent_asked_at, results_sent_at, joined_at";

function toClient(r: Row, consents: Row[], audit: Row | null): PracticeClient {
  const latest = consents[0];
  return {
    id: r.id as string,
    name: r.name as string,
    companyNumber: (r.company_number as string) ?? null,
    contactName: (r.contact_name as string) ?? null,
    contactEmail: (r.contact_email as string) ?? null,
    website: (r.website as string) ?? null,
    chName: (r.ch_name as string) ?? null,
    chStatus: (r.ch_status as string) ?? null,
    chSample: Boolean(r.ch_sample),
    elsewhere: Boolean(r.elsewhere),
    createdAt: r.created_at as string,
    consentAskedAt: (r.consent_asked_at as string) ?? null,
    consent: latest ? { granted: Boolean(latest.granted), at: latest.recorded_at as string } : null,
    audit: audit
      ? { id: audit.id as string, at: audit.created_at as string, overall: (audit.overall as number) ?? null, coverage: Number(audit.coverage), high: Number(audit.high), findings: Number(audit.findings), sample: Boolean(audit.sample) }
      : null,
    resultsSentAt: (r.results_sent_at as string) ?? null,
    joinedAt: (r.joined_at as string) ?? null,
  };
}

const latestBy = (rows: Row[], key: string) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) m.set(r[key] as string, [...(m.get(r[key] as string) ?? []), r]);
  return m;
};

async function supabasePractice(session: Session): Promise<PracticeRepo> {
  const db = await createClient();
  const practice = session.orgId;
  const load = async (ids?: string[]) => {
    let q = db.from("practice_clients").select(CLIENT_COLS).eq("practice_id", practice).order("created_at");
    if (ids) q = q.in("id", ids);
    const rows = (check(await q) ?? []) as Row[];
    if (!rows.length) return { rows, consents: new Map<string, Row[]>(), audits: new Map<string, Row[]>() };
    const clientIds = rows.map((r) => r.id as string);
    const [consents, audits] = await Promise.all([
      db.from("consent_records").select("id, practice_client_id, granted, recorded_at, wording_version").eq("kind", "accountant_data_sharing").in("practice_client_id", clientIds).order("recorded_at", { ascending: false }).order("id", { ascending: false }),
      db.from("practice_audits").select("id, client_id, created_at, overall, coverage, high, findings, sample").in("client_id", clientIds),
    ]);
    return { rows, consents: latestBy((check(consents) ?? []) as Row[], "practice_client_id"), audits: latestBy((check(audits) ?? []) as Row[], "client_id") };
  };
  return {
    async listClients() {
      const { rows, consents, audits } = await load();
      return rows.map((r) => toClient(r, consents.get(r.id as string) ?? [], audits.get(r.id as string)?.[0] ?? null));
    },
    async getClient(id) {
      const { rows, consents, audits } = await load([id]);
      const r = rows[0];
      if (!r) return null;
      const cs = consents.get(id) ?? [];
      const base = toClient(r, cs, audits.get(id)?.[0] ?? null);
      let auditDetail: ClientDetail["auditDetail"] = null;
      if (base.audit) {
        const a = check(await db.from("practice_audits").select("payload").eq("id", base.audit.id).maybeSingle()) as Row | null;
        const p = (a?.payload ?? {}) as { summary?: string; company?: { name?: string }; findings?: (InviteFinding & { pillar: string })[] };
        auditDetail = {
          summary: p.summary ?? "",
          company: p.company?.name ?? base.name,
          findings: (p.findings ?? []).map((f) => ({ title: f.title, detail: f.detail, severity: f.severity, action: f.action, sample: Boolean(f.sample), pillar: f.pillar })),
        };
      }
      return { ...base, consents: cs.map((c) => ({ granted: Boolean(c.granted), at: c.recorded_at as string, version: c.wording_version as string })), auditDetail };
    },
    async heldElsewhere(numbers) {
      if (!numbers.length) return new Set();
      return new Set((check(await db.rpc("practice_numbers_elsewhere", { practice, numbers })) as string[]) ?? []);
    },
    async addClients(list) {
      if (!list.length) return 0;
      const rows = list.map((c) => ({
        practice_id: practice, created_by: session.userId, name: c.name, company_number: c.companyNumber, contact_name: c.contactName,
        contact_email: c.contactEmail, website: c.website, ch_name: c.chName, ch_status: c.chStatus, ch_sample: c.chSample,
      }));
      // One at a time would be slow; in one go, a clash (another practice importing the same
      // company at the same moment) fails the lot. Fall back to one by one, skipping clashes.
      const all = await db.from("practice_clients").insert(rows);
      if (!all.error) return rows.length;
      if (all.error.code !== "23505") check(all);
      let n = 0;
      for (const r of rows) {
        const one = await db.from("practice_clients").insert(r);
        if (!one.error) n++;
        else if (one.error.code !== "23505") check(one);
      }
      return n;
    },
    async removeClient(id) {
      check(await db.from("practice_clients").delete().eq("id", id).eq("practice_id", practice));
    },
    async askConsent(id, linkHash) {
      check(await db.rpc("practice_ask_consent", { client: id, link_hash: linkHash }));
    },
    async saveAudit(id, a) {
      check(await db.rpc("practice_save_audit", { client: id, p: toPayload(a) }));
    },
    async sendResults(id, linkHash) {
      check(await db.rpc("practice_send_results", { client: id, link_hash: linkHash }));
    },
    async referrals() {
      const rows = (check(await db.rpc("practice_referrals", { practice })) ?? []) as Row[];
      return rows.map((r) => ({ clientId: r.client_id as string, inProgress: Number(r.in_progress), completed: Number(r.completed), jobs: Number(r.jobs) }));
    },
  };
}

async function supabaseInvite(): Promise<InviteRepo> {
  const db = await createClient();
  return {
    async view(token) {
      return (check(await db.rpc("invite_view", { token })) as InviteView | null) ?? null;
    },
    async consent(token, granted, wording, version) {
      check(await db.rpc("invite_consent", { token, granted, wording, version }));
    },
    async claim(token, session) {
      return check(await db.rpc("claim_practice_invite", { token, org: session.orgId })) as { moved: boolean; practice: string };
    },
  };
}

async function supabaseAccountantInvites(): Promise<AccountantInviteRepo> {
  const db = await createClient();
  return {
    async view(token) {
      return (check(await db.rpc("practice_invite_view", { token })) as AccountantInviteView | null) ?? null;
    },
    async accept(token) {
      return check(await db.rpc("accept_practice_invite", { token })) as string;
    },
  };
}

async function supabaseStaff(): Promise<StaffPracticeRepo> {
  const db = await createClient();
  return {
    async signedOff() {
      const r = check(await db.from("practice_settings").select("signed_off").maybeSingle()) as Row | null;
      return Boolean(r?.signed_off);
    },
    async list() {
      const [orgs, invites, clients, audits, consents, referrals] = await Promise.all([
        db.from("organizations").select("id, name, created_at").eq("type", "practice").order("created_at", { ascending: false }),
        db.from("practice_invites").select("practice_id, email, expires_at, accepted_at, created_at").order("created_at", { ascending: false }),
        db.from("practice_clients").select("id, practice_id, elsewhere, joined_at"),
        db.from("practice_audits").select("client_id"),
        db.from("consent_records").select("practice_client_id, granted, recorded_at").not("practice_client_id", "is", null).order("recorded_at", { ascending: false }),
        db.rpc("practice_referrals", {}),
      ]);
      const cl = (check(clients) ?? []) as Row[];
      const checked = new Set(((check(audits) ?? []) as Row[]).map((a) => a.client_id as string));
      const latest = new Map<string, boolean>();
      for (const c of (check(consents) ?? []) as Row[]) if (!latest.has(c.practice_client_id as string)) latest.set(c.practice_client_id as string, Boolean(c.granted));
      const refs = (check(referrals) ?? []) as Row[];
      const inv = (check(invites) ?? []) as Row[];
      return ((check(orgs) ?? []) as Row[]).map((o) => {
        const mine = cl.filter((c) => c.practice_id === o.id && !c.elsewhere);
        const r = refs.filter((x) => x.practice_id === o.id);
        return {
          id: o.id as string,
          name: o.name as string,
          createdAt: o.created_at as string,
          // Who joined, from their accepted invitations (staff don't read other people's profiles).
          accountants: [...new Set(inv.filter((i) => i.practice_id === o.id && i.accepted_at).map((i) => i.email as string))],
          pending: inv.filter((i) => i.practice_id === o.id && !i.accepted_at).map((i) => ({ email: i.email as string, expired: (i.expires_at as string) <= new Date().toISOString(), createdAt: i.created_at as string })),
          clients: mine.length,
          consented: mine.filter((c) => latest.get(c.id as string)).length,
          checked: mine.filter((c) => checked.has(c.id as string)).length,
          joined: mine.filter((c) => c.joined_at).length,
          referred: { inProgress: r.reduce((a, x) => a + Number(x.in_progress), 0), completed: r.reduce((a, x) => a + Number(x.completed), 0), jobs: r.reduce((a, x) => a + Number(x.jobs), 0) },
        };
      });
    },
    async addPractice(name, email, linkHash) {
      return check(await db.rpc("staff_add_practice", { name, email, token_hash: linkHash })) as string;
    },
    async inviteAccountant(practiceId, email, linkHash) {
      check(await db.rpc("staff_invite_accountant", { practice: practiceId, email, token_hash: linkHash }));
    },
  };
}
