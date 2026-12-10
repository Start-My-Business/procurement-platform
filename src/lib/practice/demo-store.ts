// Demo mode: the accountant portal kept in server memory, with the same rules as the database
// functions in supabase/migrations/20261217000000_accountant_portal.sql (one practice holds each
// company, no health check without the client's own consent, withdrawing deletes it, revenue
// credited only after joining). Resets when the dev server restarts. All sample data.
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { demoAudit } from "@/lib/audit/demo-store";
import type { BusinessAuditRepo, NewAudit } from "@/lib/audit/repo";
import { demoLog } from "@/lib/platform/demo-events";
import { addDemoAccountant, addDemoPractice, demoOrg, demoState, type DemoPersona } from "@/lib/platform/demo-store";
import { demoOrgJobs } from "@/lib/procurement/demo-store";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { ACCOUNTANT_INVITE_DAYS, referralTotals, type PracticeClient, type ReferredJob } from "./domain";
import type { AccountantInviteRepo, ClientDetail, InviteRepo, PracticeRepo, StaffPracticeRepo } from "./repo";

type DConsent = { granted: boolean; at: string; wording: string; version: string };
type DClient = Omit<PracticeClient, "consent" | "audit"> & {
  practiceId: string;
  tokenHash: string | null;
  joinedOrgId: string | null;
  consents: DConsent[];
  audit: { id: string; at: string; payload: NewAudit } | null;
};
type DInvite = { id: string; practiceId: string; email: string; tokenHash: string; createdAt: string; expiresAt: string; acceptedAt: string | null; acceptedBy: string | null };

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const now = () => new Date().toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const fail = (m: string): never => {
  throw new ActionError(m);
};

function seed(): { clients: DClient[]; invites: DInvite[] } {
  const base = { contactName: null, website: null, chStatus: "active", chSample: true, elsewhere: false, tokenHash: null, joinedOrgId: null, consents: [], audit: null, consentAskedAt: null, resultsSentAt: null, joinedAt: null };
  return {
    invites: [],
    clients: [
      // A client who joined through Ledger & Co: Demo Coffee Co.'s jobs are credited to the practice.
      {
        ...base, id: "pc-coffee", practiceId: "demo-practice", name: "Demo Coffee Co.", companyNumber: "10000001", chName: "DEMO COFFEE CO. LTD (SAMPLE)",
        contactName: "Sam (sample)", contactEmail: "demo@startmybusiness.com", createdAt: daysAgo(45), consentAskedAt: daysAgo(44),
        consents: [{ granted: true, at: daysAgo(44), wording: "Sample consent (demo data).", version: "practice-sharing-v1" }],
        resultsSentAt: daysAgo(42), joinedOrgId: "demo-org", joinedAt: daysAgo(40),
      },
      {
        ...base, id: "pc-wren", practiceId: "demo-practice", name: "Wren & Daughters (sample)", companyNumber: "10000002", chName: "WREN & DAUGHTERS LTD (SAMPLE)",
        contactName: "Alex Wren (sample)", contactEmail: "alex@wren.example", createdAt: daysAgo(10), consentAskedAt: daysAgo(9),
      },
      // Another practice's client, so a duplicate import shows "already with another practice".
      { ...base, id: "pc-thistle", practiceId: "demo-practice-2", name: "Thistle Tools (sample)", companyNumber: "SC123456", chName: "THISTLE TOOLS LTD (SAMPLE)", contactEmail: "hi@thistle.example", createdAt: daysAgo(80) },
    ],
  };
}

const g = globalThis as unknown as { __smbDemoPractice?: ReturnType<typeof seed> };
const store = () => (g.__smbDemoPractice ??= seed());

const latest = (c: DClient) => c.consents.at(-1) ?? null;
const consented = (c: DClient) => latest(c)?.granted === true;
const toClient = (c: DClient): PracticeClient => {
  const l = latest(c);
  const a = c.audit;
  return {
    id: c.id, name: c.name, companyNumber: c.companyNumber, contactName: c.contactName, contactEmail: c.contactEmail, website: c.website,
    chName: c.chName, chStatus: c.chStatus, chSample: c.chSample, elsewhere: c.elsewhere, createdAt: c.createdAt, consentAskedAt: c.consentAskedAt,
    consent: l ? { granted: l.granted, at: l.at } : null,
    audit: a
      ? {
          id: a.id, at: a.at, overall: a.payload.scores.overall, coverage: a.payload.scores.coverage, high: a.payload.findings.filter((f) => f.severity === "high").length,
          findings: a.payload.findings.length, sample: a.payload.company.source === "sample",
        }
      : null,
    resultsSentAt: c.resultsSentAt, joinedAt: c.joinedAt,
  };
};

function clientJobs(clients: DClient[]): { jobs: ReferredJob[]; joined: Map<string, string> } {
  const jobs: ReferredJob[] = [];
  const joined = new Map<string, string>();
  for (const c of clients) {
    if (!c.joinedOrgId || !c.joinedAt || c.elsewhere) continue;
    joined.set(c.id, c.joinedAt);
    for (const j of demoOrgJobs(c.joinedOrgId)) jobs.push({ clientId: c.id, status: j.status, price: j.price, awardedAt: j.awardedAt });
  }
  return { jobs, joined };
}

export function demoPractice(session: Session): PracticeRepo {
  const s = store();
  const practice = session.orgId;
  const actor = { actorId: session.userId, actorLabel: session.email, orgId: practice };
  const mine = () => s.clients.filter((c) => c.practiceId === practice);
  const find = (id: string) => mine().find((c) => c.id === id) ?? fail("Client not found.");
  return {
    async listClients() {
      return mine().map(toClient);
    },
    async getClient(id) {
      const c = mine().find((x) => x.id === id);
      if (!c) return null;
      const detail: ClientDetail = {
        ...toClient(c),
        consents: [...c.consents].reverse().map((x) => ({ granted: x.granted, at: x.at, version: x.version })),
        auditDetail: c.audit
          ? {
              summary: c.audit.payload.summary,
              company: c.audit.payload.company.name,
              findings: c.audit.payload.findings.map((f) => ({ title: f.title, detail: f.detail, severity: f.severity, action: f.action, sample: Boolean(f.sample), pillar: f.pillar })),
            }
          : null,
      };
      return structuredClone(detail);
    },
    async heldElsewhere(numbers) {
      const set = new Set(numbers);
      return new Set(s.clients.filter((c) => c.practiceId !== practice && !c.elsewhere && c.companyNumber && set.has(c.companyNumber)).map((c) => c.companyNumber!));
    },
    async addClients(rows) {
      let n = 0;
      for (const r of rows) {
        if (r.companyNumber && mine().some((c) => c.companyNumber === r.companyNumber)) continue;
        const elsewhere = Boolean(r.companyNumber && s.clients.some((c) => c.practiceId !== practice && !c.elsewhere && c.companyNumber === r.companyNumber));
        const c: DClient = {
          ...r, id: `pc-${randomUUID().slice(0, 8)}`, practiceId: practice, elsewhere, createdAt: now(), consentAskedAt: null, resultsSentAt: null, joinedAt: null,
          tokenHash: null, joinedOrgId: null, consents: [], audit: null,
        };
        s.clients.push(c);
        demoLog({ ...actor, entityType: "practice_clients", entityId: c.id, action: "insert", before: null, after: { name: c.name, company_number: c.companyNumber, elsewhere } });
        n++;
      }
      return n;
    },
    async removeClient(id) {
      const c = find(id);
      s.clients.splice(s.clients.indexOf(c), 1);
      demoLog({ ...actor, entityType: "practice_clients", entityId: id, action: "delete", before: { name: c.name }, after: null });
    },
    async askConsent(id, linkHash) {
      const c = find(id);
      if (c.elsewhere) fail("Another practice already works with this client on SMB.");
      if (!c.contactEmail) fail("Add a contact email first.");
      if (c.joinedOrgId) fail("This client has already joined SMB.");
      if (consented(c)) fail("This client has already agreed.");
      c.tokenHash = linkHash;
      c.consentAskedAt = now();
      demoLog({ ...actor, entityType: "practice_clients", entityId: id, action: "update", before: null, after: { consent_asked_at: c.consentAskedAt } });
    },
    async saveAudit(id, audit) {
      const c = find(id);
      if (c.elsewhere) fail("Another practice already works with this client on SMB.");
      // The acceptance criterion: no health check without the client's own consent record.
      if (!consented(c)) fail("This client hasn't agreed to the health check.");
      if (!c.companyNumber) fail("The health check needs a company number.");
      c.audit = { id: randomUUID(), at: now(), payload: structuredClone(audit) };
      demoLog({ ...actor, entityType: "practice_audits", entityId: id, action: "health check run", before: null, after: { client: c.name, overall: audit.scores.overall, findings: audit.findings.length } });
    },
    async sendResults(id, linkHash) {
      const c = find(id);
      if (c.elsewhere || !consented(c)) fail("This client hasn't agreed to the health check.");
      if (!c.audit) fail("Run the health check first.");
      if (!c.contactEmail) fail("Add a contact email first.");
      if (c.joinedOrgId) fail("This client has already joined SMB.");
      c.tokenHash = linkHash;
      c.resultsSentAt = now();
      demoLog({ ...actor, entityType: "practice_clients", entityId: id, action: "update", before: null, after: { results_sent_at: c.resultsSentAt } });
    },
    async referrals() {
      const { jobs, joined } = clientJobs(mine().filter(consented));
      return [...joined.keys()].map((clientId) => ({ clientId, ...(referralTotals(jobs, joined).byClient.get(clientId) ?? { inProgress: 0, completed: 0, jobs: 0 }) }));
    },
  };
}

export function demoInvite(): InviteRepo {
  const s = store();
  const byToken = (token: string) => s.clients.find((c) => c.tokenHash === hash(token) && !c.elsewhere) ?? null;
  return {
    async view(token) {
      const c = byToken(token);
      if (!c) return null;
      const l = latest(c);
      const a = l?.granted && c.resultsSentAt ? c.audit : null;
      return {
        client: c.name,
        practice: demoOrg(c.practiceId)?.name ?? "Your accountant",
        consent: l ? { granted: l.granted, at: l.at } : null,
        joined: Boolean(c.joinedOrgId),
        results: a
          ? {
              at: a.at, overall: a.payload.scores.overall, coverage: a.payload.scores.coverage, sample: a.payload.company.source === "sample",
              company: a.payload.company.name, summary: a.payload.summary,
              findings: a.payload.findings.map((f) => ({ title: f.title, detail: f.detail, severity: f.severity, action: f.action, sample: Boolean(f.sample) })),
            }
          : null,
      };
    },
    async consent(token, granted, wording, version) {
      const c = byToken(token) ?? fail("This link isn't valid any more.");
      c.consents.push({ granted, at: now(), wording, version });
      if (!granted) {
        c.audit = null; // withdrawing deletes the health check at once
        c.resultsSentAt = null;
      }
      demoLog({ actorId: null, actorLabel: "Client (by their link)", orgId: c.practiceId, entityType: "consent_records", entityId: c.id, action: granted ? "client agreed" : "client said no", before: null, after: { client: c.name, version } });
    },
    async claim(token, session) {
      if (session.orgType !== "customer") fail("Only the business itself can accept this invitation.");
      const c = byToken(token) ?? fail("This link isn't valid any more.");
      const practice = demoOrg(c.practiceId)?.name ?? "Your accountant";
      if (c.joinedOrgId) {
        if (c.joinedOrgId === session.orgId) return { moved: false, practice };
        fail("This invitation has already been used.");
      }
      const l = latest(c);
      if (!l?.granted) fail("Agree to share your health check with your accountant first.");
      c.joinedOrgId = session.orgId;
      c.joinedAt = now();
      let moved = false;
      if (c.audit) {
        const audits = demoAudit({ kind: "business", session }) as BusinessAuditRepo;
        if (!(await audits.consent())?.granted) {
          await audits.recordConsent(true, `Carried over from the consent you gave through your accountant's invitation:\n\n${l!.wording}`, "practice-carried-v1");
        }
        await audits.save(structuredClone(c.audit.payload));
        moved = true;
      }
      demoLog({ actorId: session.userId, actorLabel: session.email, orgId: c.practiceId, entityType: "practice_clients", entityId: c.id, action: "client joined SMB", before: null, after: { client: c.name } });
      return { moved, practice };
    },
  };
}

export function demoAccountantInvites(): AccountantInviteRepo {
  const s = store();
  const find = (token: string) => s.invites.find((i) => i.tokenHash === hash(token)) ?? null;
  return {
    async view(token) {
      const i = find(token);
      return i ? { practice: demoOrg(i.practiceId)?.name ?? "", email: i.email, expired: i.expiresAt <= now(), accepted: Boolean(i.acceptedAt) } : null;
    },
    async accept(token, session) {
      const i = find(token) ?? fail("This invitation wasn't found.");
      if (i.acceptedAt) {
        if (i.acceptedBy === session.userId) return i.practiceId;
        fail("This invitation has already been used.");
      }
      if (i.expiresAt <= now()) fail("This invitation has expired. Ask SMB to send a new one.");
      if (session.email.toLowerCase() !== i.email) fail("This invitation is for a different email address.");
      i.acceptedAt = now();
      i.acceptedBy = session.userId;
      return i.practiceId;
    },
  };
}

/** Demo mode: an accountant signing up with their invitation (the sign-up trigger does this live). */
export function demoJoinAsAccountant(token: string, email: string): DemoPersona | null {
  const i = store().invites.find((x) => x.tokenHash === hash(token));
  if (!i || i.acceptedAt || i.expiresAt <= now() || i.email !== email.trim().toLowerCase()) return null;
  const persona = addDemoAccountant({ email: i.email, practiceId: i.practiceId });
  i.acceptedAt = now();
  i.acceptedBy = persona.userId;
  return persona;
}

export function demoStaffPractices(session: Session): StaffPracticeRepo {
  const s = store();
  const invite = (practiceId: string, email: string, linkHash: string) => {
    s.invites.unshift({ id: randomUUID(), practiceId, email: email.trim().toLowerCase(), tokenHash: linkHash, createdAt: now(), expiresAt: new Date(Date.now() + ACCOUNTANT_INVITE_DAYS * 864e5).toISOString(), acceptedAt: null, acceptedBy: null });
  };
  return {
    async signedOff() {
      return true; // demo data is all sample data
    },
    async list() {
      return demoState()
        .orgs.filter((o) => o.type === "practice")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((o) => {
          const mine = s.clients.filter((c) => c.practiceId === o.id && !c.elsewhere);
          const { jobs, joined } = clientJobs(mine);
          return {
            id: o.id, name: o.name, createdAt: o.createdAt,
            accountants: demoState().personas.filter((p) => p.orgId === o.id).map((p) => p.email),
            pending: s.invites.filter((i) => i.practiceId === o.id && !i.acceptedAt).map((i) => ({ email: i.email, expired: i.expiresAt <= now(), createdAt: i.createdAt })),
            clients: mine.length,
            consented: mine.filter(consented).length,
            checked: mine.filter((c) => c.audit).length,
            joined: mine.filter((c) => c.joinedOrgId).length,
            referred: referralTotals(jobs, joined).total,
          };
        });
    },
    async addPractice(name, email, linkHash) {
      const org = addDemoPractice(name.trim().slice(0, 120));
      invite(org.id, email, linkHash);
      demoLog({ actorId: session.userId, actorLabel: session.email, orgId: org.id, entityType: "organizations", entityId: org.id, action: "insert", before: null, after: { name: org.name, type: "practice" } });
      return org.id;
    },
    async inviteAccountant(practiceId, email, linkHash) {
      if (demoOrg(practiceId)?.type !== "practice") fail("Practice not found.");
      invite(practiceId, email, linkHash);
    },
  };
}
