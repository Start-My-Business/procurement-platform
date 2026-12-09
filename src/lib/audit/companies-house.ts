import "server-only";
// Companies House public data API (https://developer.company-information.service.gov.uk).
// Free, needs a key (COMPANIES_HOUSE_API_KEY), sent as the Basic auth username.
// Without a key, a clearly labelled sample company is returned so the audit can be tried out
// (docs/DECISIONS.md, P3-1). Results are cached in memory for 24 hours (P3-11).
import { env } from "@/lib/env";
import type { CompanyRecord } from "./domain";
import { normaliseCompanyNumber } from "./domain";

const BASE = "https://api.company-information.service.gov.uk";
const DAY = 864e5;
const TIMEOUT_MS = 8000;

export const isCompaniesHouseLive = () => Boolean(env.companiesHouseKey);

export type CompanyHit = { number: string; name: string; status: string | null; address: string | null; incorporated: string | null };

export class LookupError extends Error {}

type Cached<T> = { at: number; value: T };
const cache = ((globalThis as { __smbChCache?: Map<string, Cached<unknown>> }).__smbChCache ??= new Map());

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < DAY) return hit.value;
  const value = await load();
  if (cache.size > 2000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function get<T>(path: string, allow404 = false): Promise<T | null> {
  const res = await fetch(BASE + path, {
    headers: { Authorization: "Basic " + Buffer.from(env.companiesHouseKey + ":").toString("base64"), Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  }).catch(() => {
    throw new LookupError("Companies House didn’t respond. Try again in a minute.");
  });
  if (res.status === 404 && allow404) return null;
  if (res.status === 429) throw new LookupError("Companies House is busy. Try again in a few minutes.");
  if (res.status === 401 || res.status === 403) {
    // Usually a sandbox key, or a key for another kind of application (it must be a live "REST" key).
    console.error(`Companies House rejected COMPANIES_HOUSE_API_KEY (${res.status}). Check it's a live REST API key, not a sandbox or stream key.`);
    throw new LookupError("Company lookups aren’t working right now. Please try again later.");
  }
  if (!res.ok) throw new LookupError("Companies House couldn’t be reached. Try again in a minute.");
  return (await res.json()) as T;
}

type ChAddress = { premises?: string; address_line_1?: string; address_line_2?: string; locality?: string; postal_code?: string };
const addr = (a?: ChAddress) => (a ? [a.premises, a.address_line_1, a.address_line_2, a.locality, a.postal_code].filter(Boolean).join(", ") || null : null);

/** Search by name, or look up a company number directly. */
export async function searchCompanies(query: string): Promise<CompanyHit[]> {
  const q = query.trim();
  if (!q) return [];
  if (!isCompaniesHouseLive()) return [sampleHit(q)];
  return cached(`search:${q.toLowerCase()}`, async () => {
    const number = normaliseCompanyNumber(q);
    if (number) {
      const c = await get<{ company_number: string; company_name: string; company_status?: string; registered_office_address?: ChAddress; date_of_creation?: string }>(`/company/${number}`, true);
      if (c) return [{ number: c.company_number, name: c.company_name, status: c.company_status ?? null, address: addr(c.registered_office_address), incorporated: c.date_of_creation ?? null }];
    }
    const r = await get<{ items?: { company_number: string; title: string; company_status?: string; address_snippet?: string; date_of_creation?: string }[] }>(
      `/search/companies?items_per_page=8&q=${encodeURIComponent(q)}`
    );
    return (r?.items ?? []).map((i) => ({ number: i.company_number, name: i.title, status: i.company_status ?? null, address: i.address_snippet ?? null, incorporated: i.date_of_creation ?? null }));
  });
}

type ChProfile = {
  company_name: string; company_number: string; type?: string; company_status?: string; date_of_creation?: string;
  registered_office_address?: ChAddress; sic_codes?: string[]; has_charges?: boolean; has_insolvency_history?: boolean;
  accounts?: { next_due?: string; overdue?: boolean; last_accounts?: { made_up_to?: string; type?: string } };
  confirmation_statement?: { next_due?: string; overdue?: boolean; last_made_up_to?: string };
};

/** The full record used by the audit. Returns null if the number doesn't exist. */
export async function getCompany(rawNumber: string): Promise<CompanyRecord | null> {
  const number = normaliseCompanyNumber(rawNumber);
  if (!number) return null;
  if (!isCompaniesHouseLive()) return sampleCompany(number);
  return cached(`company:${number}`, async () => {
    const p = await get<ChProfile>(`/company/${number}`, true);
    if (!p) return null;
    const [officers, psc, charges, capital] = await Promise.all([
      get<{ items?: { name: string; officer_role: string; resigned_on?: string }[] }>(`/company/${number}/officers?items_per_page=100`, true),
      get<{ active_count?: number; items?: { ceased_on?: string }[] }>(`/company/${number}/persons-with-significant-control`, true),
      p.has_charges ? get<{ unfiltered_count?: number; satisfied_count?: number; part_satisfied_count?: number }>(`/company/${number}/charges`, true) : Promise.resolve(null),
      get<{ items?: { type?: string; date?: string }[] }>(`/company/${number}/filing-history?category=capital&items_per_page=25`, true),
    ]);
    const twoYearsAgo = new Date(Date.now() - 730 * DAY).toISOString().slice(0, 10);
    const sh01 = (capital?.items ?? []).filter((i) => i.type === "SH01" && i.date && i.date >= twoYearsAgo).map((i) => i.date!).sort().at(-1) ?? null;
    return {
      source: "companies_house",
      name: p.company_name,
      number: p.company_number,
      jurisdiction: "UK (Companies House)",
      type: p.type ?? null,
      status: p.company_status ?? null,
      incorporated: p.date_of_creation ?? null,
      address: addr(p.registered_office_address),
      sicCodes: p.sic_codes ?? [],
      directors: (officers?.items ?? []).filter((o) => !o.resigned_on && /director/.test(o.officer_role)).map((o) => o.name),
      pscCount: psc ? (psc.active_count ?? (psc.items ?? []).filter((i) => !i.ceased_on).length) : 0,
      accounts: p.accounts ? { lastMadeUpTo: p.accounts.last_accounts?.made_up_to ?? null, nextDue: p.accounts.next_due ?? null, overdue: Boolean(p.accounts.overdue), type: p.accounts.last_accounts?.type ?? null } : null,
      confirmation: p.confirmation_statement ? { lastMadeUpTo: p.confirmation_statement.last_made_up_to ?? null, nextDue: p.confirmation_statement.next_due ?? null, overdue: Boolean(p.confirmation_statement.overdue) } : null,
      outstandingCharges: p.has_charges ? Math.max(0, (charges?.unfiltered_count ?? 0) - (charges?.satisfied_count ?? 0)) : 0,
      insolvencyHistory: Boolean(p.has_insolvency_history),
      lastShareAllotment: sh01,
    } satisfies CompanyRecord;
  });
}

// ---------- sample data (no key set) ----------
// One made-up company, the same every time for a given number, so the flow can be shown without
// a key. Every check built from it is marked "Sample" in the results.
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const SAMPLE_NUMBER = "00000000";

function sampleHit(q: string): CompanyHit {
  const number = normaliseCompanyNumber(q) ?? SAMPLE_NUMBER;
  return { number, name: sampleName(q), status: "active", address: "1 Sample Street, Anytown, AB1 2CD (sample)", incorporated: iso(-5 * 365) };
}
const sampleName = (q: string) => (normaliseCompanyNumber(q) || !q.trim() ? "Sample Trading Ltd" : `${q.trim().replace(/\s+(ltd|limited)\.?$/i, "")} Ltd`.slice(0, 80));

export function sampleCompany(number = SAMPLE_NUMBER, name = "Sample Trading Ltd"): CompanyRecord {
  return {
    source: "sample",
    name,
    number,
    jurisdiction: "UK (Companies House)",
    type: "ltd",
    status: "active",
    incorporated: iso(-5 * 365),
    address: "1 Sample Street, Anytown, AB1 2CD (sample)",
    sicCodes: ["62020"],
    directors: ["SAMPLE, Director One", "SAMPLE, Director Two"],
    pscCount: 1,
    accounts: { lastMadeUpTo: iso(-280), nextDue: iso(45), overdue: false, type: "micro-entity" },
    confirmation: { lastMadeUpTo: iso(-340), nextDue: iso(39), overdue: false },
    outstandingCharges: 1,
    insolvencyHistory: false,
    lastShareAllotment: null,
  };
}
