// Demo mode: audits kept in server memory, with the same rules as the database functions
// (consent first, visitors only reach their own audit by key, findings closed on sign-off,
// declining deletes the data). Resets when the dev server restarts.
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { demoLog } from "@/lib/platform/demo-events";
import { demoOrg } from "@/lib/platform/demo-store";
import { demoRequestOrg, demoRequestStatus } from "@/lib/procurement/demo-store";
import { ActionError } from "@/lib/procurement/errors";
import { AI_FIX_SHARE, VISITOR_AUDIT_DAYS, type Finding } from "./domain";
const strip = <T extends Owned>({ orgId: _o, visitorHash: _v, ...rest }: T) => (void _o, void _v, rest);
import type { AuditRecord, AuditRepo, BusinessAuditRepo, Evidence, Owner, StaffAuditRepo, WebsiteConnection, WebsiteFix } from "./repo";

type DFinding = Finding & { sample: boolean };
type DAudit = Omit<AuditRecord, "findings"> & { orgId: string | null; visitorHash: string | null; findings: DFinding[] };
type DConsent = { orgId: string | null; visitorHash: string | null; granted: boolean; at: string; wording: string; version: string };
// Each belongs to a business (orgId) or a signed-out visitor (visitorHash), never both.
type Owned = { orgId: string | null; visitorHash: string | null };
type DEvidence = Evidence & Owned;
type DConnection = WebsiteConnection & Owned;
type DFix = WebsiteFix & Owned;

type DStore = { audits: DAudit[]; consents: DConsent[]; evidence: DEvidence[]; hits: { key: string; at: number }[]; connections: DConnection[]; fixes: DFix[]; fixShare: number };
const g = globalThis as unknown as { __smbDemoAudit?: DStore };
const store = () => {
  const s = (g.__smbDemoAudit ??= { audits: [], consents: [], evidence: [], hits: [], connections: [], fixes: [], fixShare: AI_FIX_SHARE });
  s.connections ??= [];
  s.fixes ??= [];
  s.fixShare ??= AI_FIX_SHARE;
  return s;
};
const clone = <T,>(v: T): T => structuredClone(v);
const fail = (m: string): never => {
  throw new ActionError(m);
};
const hash = (key: string) => {
  if (!key || key.length < 32) fail("Your audit session has expired. Start again.");
  return createHash("sha256").update(key).digest("hex");
};
const now = () => new Date().toISOString();

/** Close findings whose job has been signed off (the database does this with a trigger). */
function settle(a: DAudit): DAudit {
  for (const f of a.findings)
    if (f.requestId && (f.status === "open" || f.status === "in_progress") && demoRequestStatus(f.requestId) === "completed") f.status = "done";
  return a;
}
const live = (a: DAudit) => !a.expiresAt || a.expiresAt > now();
const toRecord = (a: DAudit): AuditRecord => {
  const { orgId, visitorHash, ...rest } = clone(settle(a));
  void orgId;
  void visitorHash;
  return rest;
};

export function demoAudit(owner: Owner): AuditRepo | BusinessAuditRepo {
  const s = store();
  const orgId = owner.kind === "business" ? owner.session.orgId : null;
  const vh = owner.kind === "visitor" ? hash(owner.key) : null;
  const mine = (a: { orgId: string | null; visitorHash: string | null }) => (orgId ? a.orgId === orgId : a.visitorHash === vh);
  const actor = owner.kind === "business" ? { actorId: owner.session.userId, actorLabel: owner.session.email } : { actorId: null, actorLabel: "Visitor" };
  const consent = () => s.consents.filter(mine).at(-1) ?? null;
  const consented = () => Boolean(consent()?.granted);
  const audits = () => s.audits.filter((a) => mine(a) && live(a)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const owned = { orgId, visitorHash: vh };
  // A visit keeps a visitor's audits for another 12 months (placeholder, P3-27).
  const touch = () => {
    if (!vh) return;
    const until = new Date(Date.now() + VISITOR_AUDIT_DAYS * 864e5).toISOString();
    for (const a of s.audits) if (a.visitorHash === vh && live(a)) a.expiresAt = until;
  };
  const findingById = (id: string) => {
    for (const a of s.audits.filter((x) => mine(x) && live(x))) {
      const f = a.findings.find((x) => x.id === id);
      if (f) return { a, f };
    }
    return fail("Finding not found");
  };

  const base: AuditRepo = {
    ownerTag: orgId ? `org:${orgId}` : `visitor:${vh}`,
    async consent() {
      const c = consent();
      return c ? { granted: c.granted, at: c.at } : null;
    },
    async recordConsent(granted, wording, version) {
      s.consents.push({ orgId, visitorHash: vh, granted, at: now(), wording, version });
      demoLog({ ...actor, orgId, entityType: "consent_records", entityId: randomUUID(), action: "insert", before: null, after: { kind: "gdpr_audit", granted, wording_version: version } });
      if (!granted) {
        s.audits = s.audits.filter((a) => !mine(a));
        s.evidence = s.evidence.filter((e) => !mine(e));
        s.connections = s.connections.filter((c) => !mine(c));
        s.fixes = s.fixes.filter((f) => !mine(f) || f.status === "applied" || f.status === "undone");
        for (const f of s.fixes) if (mine(f)) f.auditId = null;
      }
    },
    async latest() {
      touch();
      const a = audits()[0];
      return a ? toRecord(a) : null;
    },
    async get(id) {
      touch();
      const a = audits().find((x) => x.id === id);
      return a ? toRecord(a) : null;
    },
    async history() {
      return audits().map((a) => ({ id: a.id, createdAt: a.createdAt, overall: a.scores.overall, coverage: a.scores.coverage, companyName: a.company.name }));
    },
    async save(input) {
      if (owner.kind === "business" && demoOrg(owner.session.orgId)?.type !== "customer") fail("Only the business itself can run its audit");
      if (!consented()) fail("Agree to the data notice before running the audit");
      if (vh) {
        const mineAll = s.audits.filter((a) => a.visitorHash === vh);
        if (mineAll.filter((a) => Date.parse(a.createdAt) > Date.now() - 36e5).length >= 5 || mineAll.length >= 50)
          fail("You’ve run a lot of audits. Try again later.");
      }
      const id = randomUUID();
      s.audits.push({
        ...clone(input),
        id,
        createdAt: now(),
        expiresAt: vh ? new Date(Date.now() + VISITOR_AUDIT_DAYS * 864e5).toISOString() : null,
        orgId,
        visitorHash: vh,
        findings: input.findings.map((f) => ({
          ...clone(f),
          id: randomUUID(),
          sample: Boolean(f.sample),
          status: vh ? "open" : f.status,
          requestId: !vh && f.requestId && demoRequestOrg(f.requestId) === orgId ? f.requestId : null,
        })),
      });
      touch();
      demoLog({ ...actor, orgId, entityType: "health_checks", entityId: id, action: "audit run", before: null, after: { company: input.company.name, overall: input.scores.overall, coverage: input.scores.coverage, findings: input.findings.length, visitor: Boolean(vh) } });
      return id;
    },
    async rateLimit(bucket, subject, max, windowSecs) {
      const key = `${bucket}:${subject}`;
      s.hits = s.hits.filter((h) => h.at > Date.now() - 864e5);
      if (s.hits.filter((h) => h.key === key && h.at > Date.now() - windowSecs * 1000).length >= max) return false;
      s.hits.push({ key, at: Date.now() });
      return true;
    },
    async setFindingStatus(id, status) {
      const { f } = findingById(id);
      demoLog({ ...actor, orgId, entityType: "health_findings", entityId: id, action: "update", before: { status: f.status }, after: { status } });
      f.status = status;
    },
    async evidence() {
      return clone(s.evidence.filter(mine)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(strip);
    },
    async addEvidence(e) {
      if (!consented()) fail("Agree to the data notice before adding to your audit");
      if (vh && s.evidence.filter(mine).length >= 50) fail("You’ve added a lot already. Remove something first.");
      const id = randomUUID();
      // Visitors' files are never kept (the database refuses a file for them too).
      s.evidence.push({ id, ...owned, kind: e.kind, data: clone(e.data), source: e.source, fileName: vh ? null : (e.file?.name.slice(0, 200) ?? null), createdAt: now() });
      touch();
      demoLog({ ...actor, orgId, entityType: "audit_evidence", entityId: id, action: "insert", before: null, after: { kind: e.kind, source: e.source } });
    },
    async removeEvidence(id) {
      const before = s.evidence.length;
      s.evidence = s.evidence.filter((e) => !(e.id === id && mine(e)));
      if (s.evidence.length !== before) demoLog({ ...actor, orgId, entityType: "audit_evidence", entityId: id, action: "delete", before: null, after: null });
    },
    async websiteConnection() {
      const c = s.connections.find(mine);
      return c ? clone(strip(c)) : null;
    },
    async connectWebsite(c) {
      if (!consented()) fail("Agree to the data notice before connecting your website");
      if (orgId && demoOrg(orgId)?.type !== "customer") fail("Only the business itself can connect its website");
      s.connections = s.connections.filter((x) => !mine(x));
      const id = randomUUID();
      s.connections.push({ ...clone(c), id, ...owned, createdAt: now() });
      touch();
      demoLog({ ...actor, orgId, entityType: "website_connections", entityId: id, action: "insert", before: null, after: { site_url: c.siteUrl, username: c.username } });
    },
    async connectionSecret() {
      return null; // demo mode never keeps a password
    },
    async disconnectWebsite() {
      const c = s.connections.find(mine);
      s.connections = s.connections.filter((x) => !mine(x));
      if (c) demoLog({ ...actor, orgId, entityType: "website_connections", entityId: c.id, action: "delete", before: null, after: null });
    },
    async fixes(auditId) {
      return clone(s.fixes.filter((f) => mine(f) && f.auditId === auditId)).map(strip);
    },
    async suggestFixes(auditId, list) {
      if (!consented()) fail("Agree to the data notice before suggesting fixes");
      if (!s.audits.some((a) => a.id === auditId && mine(a) && live(a))) fail("Audit not found");
      for (const f of list) {
        if (s.fixes.some((x) => x.auditId === auditId && x.imageUrl === f.imageUrl)) continue;
        const id = randomUUID();
        s.fixes.push({ ...clone(f), id, ...owned, auditId, appliedText: null, status: "proposed", targets: [], error: null, liveChecked: null, simulated: true, appliedAt: null, undoneAt: null, createdAt: now() });
        demoLog({ ...actor, orgId, entityType: "website_fixes", entityId: id, action: "insert", before: null, after: { image_url: f.imageUrl, suggested: f.suggested, suggested_by: f.suggestedBy } });
      }
    },
    async updateFix(id, patch) {
      const f = s.fixes.find((x) => x.id === id && mine(x)) ?? fail("Fix not found");
      if (patch.status === "applied" && !(patch.appliedText ?? f.appliedText)) fail("Approve the alt text first");
      demoLog({ ...actor, orgId, entityType: "website_fixes", entityId: id, action: "update", before: { status: f.status }, after: { ...patch, targets: undefined } });
      Object.assign(f, clone(patch));
    },
    async fixShare() {
      return store().fixShare;
    },
  };
  if (owner.kind === "visitor") return base;

  const business: BusinessAuditRepo = {
    ...base,
    async linkRequest(findingId, requestId) {
      const { f } = findingById(findingId);
      if (demoRequestOrg(requestId) !== orgId) fail("Request not found");
      demoLog({ ...actor, orgId, entityType: "health_findings", entityId: findingId, action: "update", before: { status: f.status, request_id: f.requestId }, after: { status: "in_progress", request_id: requestId } });
      f.requestId = requestId;
      f.status = "in_progress";
    },
    async finding(id) {
      const hit = s.audits.filter((x) => x.orgId === orgId).flatMap((a) => settle(a).findings.map((f) => ({ a, f }))).find((x) => x.f.id === id);
      return hit ? { ...clone(hit.f), auditId: hit.a.id } : null;
    },
    async claim(key) {
      if (demoOrg(orgId!)?.type !== "customer") fail("Only the business itself can keep this audit");
      const h = hash(key);
      for (const c of s.consents.filter((c) => c.visitorHash === h)) Object.assign(c, { orgId, visitorHash: null });
      s.audits = s.audits.filter((a) => a.visitorHash !== h || live(a));
      const moved = s.audits.filter((a) => a.visitorHash === h);
      for (const a of moved) Object.assign(a, { orgId, visitorHash: null, expiresAt: null });
      for (const e of s.evidence.filter((x) => x.visitorHash === h)) Object.assign(e, { orgId, visitorHash: null });
      // One website connection per business: keep the business's own if it already has one.
      if (s.connections.some((c) => c.orgId === orgId)) s.connections = s.connections.filter((c) => c.visitorHash !== h);
      else for (const c of s.connections.filter((x) => x.visitorHash === h)) Object.assign(c, { orgId, visitorHash: null });
      for (const f of s.fixes.filter((x) => x.visitorHash === h)) Object.assign(f, { orgId, visitorHash: null });
      if (moved.length) demoLog({ ...actor, orgId, entityType: "health_checks", entityId: orgId!, action: "claimed on first order", before: null, after: { audits: moved.length } });
      return moved.length;
    },
  };
  return business;
}

export function demoStaffAudits(session?: { userId: string; email: string }): StaffAuditRepo {
  return {
    async fixShare() {
      return store().fixShare;
    },
    async setFixShare(share) {
      if (!(share >= 0 && share <= 1)) fail("Enter a share between 0% and 100%");
      demoLog({ actorId: session?.userId ?? null, actorLabel: session?.email ?? "Staff", orgId: null, entityType: "audit_settings", entityId: "audit_settings", action: "update", before: { ai_fix_share: store().fixShare }, after: { ai_fix_share: share } });
      store().fixShare = share;
    },
    async list() {
      return store()
        .audits.filter((a) => a.orgId)
        .map(settle)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((a) => ({
          id: a.id, createdAt: a.createdAt, overall: a.scores.overall, coverage: a.scores.coverage, companyName: a.company.name,
          orgId: a.orgId!, orgName: demoOrg(a.orgId!)?.name ?? "",
          open: a.findings.filter((f) => f.status === "open").length, inProgress: a.findings.filter((f) => f.status === "in_progress").length,
          done: a.findings.filter((f) => f.status === "done").length, high: a.findings.filter((f) => f.severity === "high" && f.status === "open").length,
        }));
    },
  };
}

export function demoAuditCleanup() {
  const s = store();
  const before = s.audits.length;
  s.audits = s.audits.filter(live);
  return { audits: before - s.audits.length, consents: 0, rateLimits: 0 };
}
