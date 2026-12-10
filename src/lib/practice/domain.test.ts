import { describe, expect, it } from "vitest";
import {
  batchFor,
  bookCounts,
  canAsk,
  canCheck,
  canSend,
  cleanWebsite,
  clientConsentWording,
  clientKey,
  clientStage,
  isToken,
  parseClientCsv,
  planImport,
  rankClients,
  referralTotals,
  splitCsv,
  toImport,
  topFindings,
  type PracticeClient,
} from "./domain";

const client = (p: Partial<PracticeClient> = {}): PracticeClient => ({
  id: p.id ?? "c1",
  name: "Acme Ltd",
  companyNumber: "01234567",
  contactName: null,
  contactEmail: "owner@acme.test",
  website: null,
  chName: null,
  chStatus: null,
  chSample: false,
  elsewhere: false,
  createdAt: "2026-12-01T10:00:00Z",
  consentAskedAt: null,
  consent: null,
  audit: null,
  resultsSentAt: null,
  joinedAt: null,
  ...p,
});
const yes = { granted: true, at: "2026-12-02T10:00:00Z" };
const no = { granted: false, at: "2026-12-02T10:00:00Z" };
const audit = (overall: number | null, high = 0) => ({ id: "a", at: "2026-12-03T10:00:00Z", overall, coverage: 3, high, findings: high + 2, sample: false });

describe("reading a CSV", () => {
  it("handles quotes, commas inside quotes, CRLF and a byte-order mark", () => {
    expect(splitCsv('﻿a,b\r\n"Smith, Jones & Co","say ""hi"""\r\n\r\n')).toEqual([
      ["a", "b"],
      ["Smith, Jones & Co", 'say "hi"'],
    ]);
  });

  it("accepts semicolons and tabs, which some practice software exports", () => {
    expect(splitCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(splitCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("finds the columns by their usual names, in any order", () => {
    const r = parseClientCsv("Email,Company No.,Client name,Website,Contact\nJO@Acme.test,1234567,Acme Ltd,acme.test,Jo Bloggs");
    expect(r.problems).toEqual([]);
    expect(r.rows).toEqual([
      { line: 2, name: "Acme Ltd", companyNumber: "01234567", badNumber: null, contactName: "Jo Bloggs", contactEmail: "jo@acme.test", website: "https://acme.test/" },
    ]);
  });

  it("needs a name column", () => {
    const r = parseClientCsv("Company number,Email\n01234567,a@b.test");
    expect(r.rows).toEqual([]);
    expect(r.problems[0]).toMatch(/column for the client's name/);
  });

  it("keeps a row with a bad company number or email, and says what was left out", () => {
    const r = parseClientCsv("Client name,Company number,Email\nAcme,ABC,not-an-email\n,01234567,x@y.test");
    expect(r.rows[0]).toMatchObject({ name: "Acme", companyNumber: null, badNumber: "ABC", contactEmail: null });
    expect(r.problems).toEqual(['Row 2: "not-an-email" isn\'t an email address, so it was left out.', "Row 3: no client name, so it was skipped."]);
  });

  it("stops at the row limit and says so", () => {
    const body = Array.from({ length: 5 }, (_, i) => `Client ${i}`).join("\n");
    const r = parseClientCsv(`Name\n${body}`, 3);
    expect(r.rows).toHaveLength(3);
    expect(r.tooMany).toBe(true);
  });

  it("says when the file is empty", () => {
    expect(parseClientCsv(" \n ").problems).toEqual(["The file is empty."]);
  });

  it("only keeps plain web addresses", () => {
    expect(cleanWebsite("www.acme.test/about")).toBe("https://www.acme.test/about");
    expect(cleanWebsite("javascript:alert(1)")).toBeNull();
    expect(cleanWebsite("localhost")).toBeNull();
    expect(cleanWebsite("https://user:pw@acme.test")).toBeNull();
  });
});

describe("de-duplication", () => {
  const rows = parseClientCsv(
    ["Client name,Company number,Email", "Acme Ltd,01234567,a@acme.test", "Acme Limited,1234567,b@acme.test", "Beta,07654321,", "Gamma,SC123456,", "Delta,,d@delta.test", "Delta Ltd,,d@delta.test"].join("\n")
  ).rows;

  it("matches the same company number, and the same name and email when there's no number", () => {
    expect(clientKey({ name: "Delta Ltd", companyNumber: null, contactEmail: "D@delta.test" })).toBe(clientKey({ name: "delta", companyNumber: null, contactEmail: "d@delta.test" }));
    const plan = planImport(rows, [{ name: "Beta", companyNumber: "07654321", contactEmail: null }], new Set(["SC123456"]));
    expect(plan.map((r) => [r.name, r.plan])).toEqual([
      ["Acme Ltd", "new"],
      ["Acme Limited", "duplicate_in_file"],
      ["Beta", "already_yours"],
      ["Gamma", "elsewhere"],
      ["Delta", "new"],
      ["Delta Ltd", "duplicate_in_file"],
    ]);
    expect(toImport(plan).map((r) => r.name)).toEqual(["Acme Ltd", "Gamma", "Delta"]);
  });
});

describe("where a client is up to", () => {
  it("follows the steps from consent to joining", () => {
    expect(clientStage(client())).toBe("to_ask");
    expect(clientStage(client({ contactEmail: null }))).toBe("no_email");
    expect(clientStage(client({ consentAskedAt: "2026-12-01" }))).toBe("asked");
    expect(clientStage(client({ consent: no }))).toBe("declined");
    expect(clientStage(client({ consent: yes, companyNumber: null }))).toBe("no_number");
    expect(clientStage(client({ consent: yes }))).toBe("to_check");
    expect(clientStage(client({ consent: yes, audit: audit(60) }))).toBe("checked");
    expect(clientStage(client({ consent: yes, audit: audit(60), resultsSentAt: "2026-12-04" }))).toBe("sent");
    expect(clientStage(client({ consent: yes, joinedAt: "2026-12-05" }))).toBe("joined");
    expect(clientStage(client({ elsewhere: true, consent: yes }))).toBe("elsewhere");
  });

  it("only checks a client whose own latest answer is yes, with a number, held by this practice", () => {
    expect(canCheck(client({ consent: yes }))).toBe(true);
    expect(canCheck(client())).toBe(false);
    expect(canCheck(client({ consentAskedAt: "2026-12-01" }))).toBe(false);
    expect(canCheck(client({ consent: no }))).toBe(false);
    expect(canCheck(client({ consent: yes, companyNumber: null }))).toBe(false);
    expect(canCheck(client({ consent: yes, elsewhere: true }))).toBe(false);
  });

  it("asks, and sends results, only when it makes sense", () => {
    expect(canAsk(client())).toBe(true);
    expect(canAsk(client({ consent: no }))).toBe(true);
    expect(canAsk(client({ consent: yes }))).toBe(false);
    expect(canAsk(client({ elsewhere: true }))).toBe(false);
    expect(canAsk(client({ contactEmail: null }))).toBe(false);
    expect(canSend(client({ consent: yes, audit: audit(50) }))).toBe(true);
    expect(canSend(client({ consent: no, audit: audit(50) }))).toBe(false);
    expect(canSend(client({ consent: yes }))).toBe(false);
  });

  it("splits a batch: consenting clients first, ten at a time, and says why the rest are skipped", () => {
    const list = [
      ...Array.from({ length: 12 }, (_, i) => client({ id: `ok${i}`, consent: yes })),
      client({ id: "asked", consentAskedAt: "2026-12-01" }),
      client({ id: "declined", consent: no }),
      client({ id: "nonum", consent: yes, companyNumber: null }),
      client({ id: "other", consent: yes, elsewhere: true }),
      client({ id: "joined", consent: yes, joinedAt: "2026-12-05" }),
    ];
    const b = batchFor(list);
    expect(b.joined.map((c) => c.id)).toEqual(["joined"]);
    expect(b.run).toHaveLength(10);
    expect(b.later).toHaveLength(2);
    expect(b.noConsent.map((c) => c.id)).toEqual(["asked", "declined"]);
    expect(b.noNumber.map((c) => c.id)).toEqual(["nonum"]);
    expect(b.elsewhere.map((c) => c.id)).toEqual(["other"]);
    expect(b.run.every(canCheck)).toBe(true);
  });
});

describe("the client book", () => {
  it("ranks checked clients by health score, weakest first, then by serious findings", () => {
    const list = [
      client({ id: "waiting", name: "A waiting" }),
      client({ id: "other", name: "B other", elsewhere: true }),
      client({ id: "good", name: "C good", consent: yes, audit: audit(80) }),
      client({ id: "weak", name: "D weak", consent: yes, audit: audit(40, 1) }),
      client({ id: "weaker", name: "E weaker", consent: yes, audit: audit(40, 3) }),
      client({ id: "ready", name: "F ready", consent: yes }),
    ];
    expect(rankClients(list).map((c) => c.id)).toEqual(["weaker", "weak", "good", "ready", "waiting", "other"]);
  });

  it("counts each step", () => {
    const c = bookCounts([client(), client({ consent: yes }), client({ consent: yes, audit: audit(70) }), client({ consent: yes, joinedAt: "2026-12-05", audit: audit(70) }), client({ elsewhere: true, consent: yes })]);
    expect(c).toEqual({ clients: 5, toAsk: 1, waiting: 0, consented: 3, toCheck: 1, checked: 2, joined: 1, elsewhere: 1 });
  });
});

describe("referral attribution", () => {
  const joined = new Map([["c1", "2026-12-05T00:00:00Z"], ["c2", "2026-12-06T00:00:00Z"]]);

  it("credits the customer price of jobs awarded after joining, in progress and completed", () => {
    const { byClient, total } = referralTotals(
      [
        { clientId: "c1", status: "underway", price: 1650, awardedAt: "2026-12-06T00:00:00Z" },
        { clientId: "c1", status: "completed", price: 345.5, awardedAt: "2026-12-07T00:00:00Z" },
        { clientId: "c1", status: "cancelled", price: 900, awardedAt: "2026-12-07T00:00:00Z" },
        { clientId: "c1", status: "quotes", price: null, awardedAt: null },
        { clientId: "c2", status: "underway", price: 500, awardedAt: "2026-12-01T00:00:00Z" }, // before joining
        { clientId: "c3", status: "completed", price: 700, awardedAt: "2026-12-07T00:00:00Z" }, // never joined
      ],
      joined
    );
    expect(byClient.get("c1")).toEqual({ inProgress: 1650, completed: 345.5, jobs: 2 });
    expect(byClient.has("c2")).toBe(false);
    expect(byClient.has("c3")).toBe(false);
    expect(total).toEqual({ inProgress: 1650, completed: 345.5, jobs: 2 });
  });
});

describe("the client's page", () => {
  it("leads with the most serious findings", () => {
    const fs = [
      { title: "a", severity: "low" as const },
      { title: "b", severity: "high" as const },
      { title: "c", severity: "medium" as const },
      { title: "d", severity: "high" as const },
    ];
    expect(topFindings(fs).map((f) => f.title)).toEqual(["b", "d", "c"]);
  });

  it("names the practice in the wording the client agrees to", () => {
    const w = clientConsentWording("Ledger & Co");
    expect(w).toContain("Ledger & Co has asked Start My Business");
    expect(w).toMatch(/withdraw at any time/);
    expect(w).toMatch(/how much you spend/);
  });

  it("only accepts well-formed tokens", () => {
    expect(isToken("a".repeat(43))).toBe(true);
    expect(isToken("a".repeat(42))).toBe(false);
    expect(isToken("../" + "a".repeat(40))).toBe(false);
    expect(isToken(undefined)).toBe(false);
  });
});
