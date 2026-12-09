// Reading a business's public website and DNS for the health audit (docs/DECISIONS.md, P3-12).
// The owner types the address, so this is guarded: http/https on the standard ports only; every
// address the name resolves to is checked at connect time (so DNS can't point us at an internal
// service, even after a redirect); at most 3 redirects; 8 seconds; 1 MB; nothing on the page is run.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { TLSSocket } from "node:tls";
import type { HtmlFacts, WebsiteResult } from "./domain";
import { analyseSeoPage, robotsBlocksAll, seoIssues, sitemapFromRobots, type SeoPage, type SeoReport } from "./seo";

const TIMEOUT_MS = 8000;
const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
const UA = "SMB-HealthAudit/1.0 (+business health check requested by the site owner)";

// ---------- the address guard (pure, tested) ----------
const v4 = (ip: string) => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const V4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];
const inV4 = (ip: string, [base, bits]: [string, number]) => bits === 0 || v4(ip) >>> (32 - bits) === v4(base) >>> (32 - bits);

/** Expand an IPv6 address to 8 groups of numbers. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const n = v4(tail[1]);
    s = s.slice(0, -tail[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, rest] = s.split("::");
  const a = head ? head.split(":") : [];
  const b = rest !== undefined ? (rest ? rest.split(":") : []) : [];
  if (rest === undefined && a.length !== 8) return null;
  const groups = [...a, ...Array(8 - a.length - b.length).fill("0"), ...b].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/** True for any address that isn't on the public internet (and for anything we can't parse). */
export function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip.split("%")[0]);
  if (kind === 4) return V4_BLOCKED.some((r) => inV4(ip, r));
  if (kind !== 6) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  const embedded4 = () => [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return g[5] === 0 && g[6] === 0 ? true : isPrivateIp(embedded4()); // ::, ::1, ::ffff:a.b.c.d, ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateIp(embedded4()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x2002) return isPrivateIp([g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255].join(".")); // 6to4
  return false;
}

export class WebsiteError extends Error {}

/** Turn what the owner typed into a URL we're willing to fetch, or explain why not. */
export function normaliseWebsite(raw: string): URL {
  const t = raw.trim();
  if (!t) throw new WebsiteError("Enter your website address.");
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    throw new WebsiteError("That doesn’t look like a website address.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new WebsiteError("Only http and https addresses can be checked.");
  if (u.username || u.password) throw new WebsiteError("Leave out any username or password.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new WebsiteError("Only websites on the standard ports can be checked.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) ? isPrivateIp(host) : !host.includes(".") || /\.(local|localhost|internal|lan|home|corp|test|invalid)$/i.test(host) || host === "localhost")
    throw new WebsiteError("That address isn’t a public website.");
  u.hash = "";
  return u;
}

// ---------- reading the page (pure, tested) ----------
const TRACKERS: [string, RegExp][] = [
  ["Google Analytics", /googletagmanager\.com\/gtag|google-analytics\.com\/(analytics|ga|g\/collect)|gtag\(['"]config/i],
  ["Google Tag Manager", /googletagmanager\.com\/gtm\.js/i],
  ["Meta Pixel", /connect\.facebook\.net\/[^"']*\/fbevents\.js|fbq\(['"]init/i],
  ["Hotjar", /static\.hotjar\.com|hotjar\.com\/c\/hotjar/i],
  ["LinkedIn Insight", /snap\.licdn\.com\/li\.lms-analytics/i],
  ["TikTok Pixel", /analytics\.tiktok\.com/i],
  ["Microsoft Clarity", /clarity\.ms\/tag/i],
];
const CONSENT: [string, RegExp][] = [
  ["Cookiebot", /consent\.cookiebot\.com|cookiebot/i],
  ["OneTrust", /cdn\.cookielaw\.org|onetrust/i],
  ["CookieYes", /cookieyes/i],
  ["Termly", /app\.termly\.io/i],
  ["iubenda", /iubenda\.com/i],
  ["Osano", /osano\.com/i],
  ["Complianz", /complianz/i],
  ["Civic Cookie Control", /cc\.cdn\.civiccomputing\.com|cookiecontrol/i],
  ["Usercentrics", /usercentrics/i],
  ["Didomi", /didomi/i],
  ["Quantcast Choice", /quantcast\.mgr\.consensu|cmp\.quantcast/i],
  ["CookieScript", /cookie-script\.com/i],
  ["Google consent mode", /gtag\(\s*['"]consent['"]\s*,\s*['"]default/i],
  ["banner", /(id|class)=["'][^"']*(cookie[-_]?(banner|consent|notice|bar|law)|gdpr[-_]?(banner|consent))/i],
];
const BOOKING: [string, RegExp][] = [
  ["Calendly", /calendly\.com/i], ["Acuity", /acuityscheduling\.com/i], ["HubSpot", /js\.hs-scripts\.com|meetings\.hubspot\.com/i],
  ["Intercom", /widget\.intercom\.io|intercomSettings/i], ["Drift", /js\.driftt\.com/i], ["tawk.to", /embed\.tawk\.to/i], ["Crisp", /client\.crisp\.chat/i],
  ["Zendesk chat", /static\.zdassets\.com/i], ["LiveChat", /cdn\.livechatinc\.com/i], ["Tidio", /code\.tidio\.co/i], ["WhatsApp", /wa\.me\/|api\.whatsapp\.com\/send/i],
  ["Fresha", /fresha\.com/i], ["Booksy", /booksy\.com/i], ["SimplyBook", /simplybook\.(me|it)/i], ["Setmore", /setmore\.com/i], ["OpenTable", /opentable\.(co\.uk|com)/i],
];
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export function analyseHtml(html: string, companyNumber: string | null): HtmlFacts {
  const text = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const num = companyNumber?.replace(/^0+/, "");
  return {
    title: title ? decode(title).slice(0, 200) || null : null,
    metaDescription: /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{10,}/i.test(html) || /<meta[^>]+content=["'][^"']{10,}["'][^>]+name=["']description["']/i.test(html),
    viewport: /<meta[^>]+name=["']viewport["']/i.test(html),
    structuredData: /application\/ld\+json|itemscope/i.test(html),
    privacyLink: /<a[^>]+href=["'][^"']*privacy/i.test(html) || /privacy (policy|notice)/i.test(text),
    cookieBanner: CONSENT.find(([, re]) => re.test(html))?.[0] ?? null,
    trackers: TRACKERS.filter(([, re]) => re.test(html)).map(([n]) => n),
    companyNumberShown: /compan(y|ies) (registration |reg\.? )?(no\.?|number)|registered (in england|in scotland|in northern ireland|number|no\.?)/i.test(text) || Boolean(num && new RegExp(`\\b0*${num}\\b`).test(text)),
    registeredOfficeShown: /registered (office|address)/i.test(text),
    form: /<form[\s\S]*?(type=["'](email|tel)["']|<textarea)[\s\S]*?<\/form>/i.test(html),
    chatOrBooking: BOOKING.find(([, re]) => re.test(html))?.[0] ?? null,
  };
}

// ---------- fetching (network) ----------
/** dns.lookup that refuses names resolving to any non-public address. Used at connect time. */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (callback as (e: Error | null) => void)(err);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      return (callback as (e: Error | null) => void)(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }));
    }
    if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

type Page = { url: URL; status: number; headers: http.IncomingHttpHeaders; body: string; bytes: Buffer; truncated: boolean; certDaysLeft: number | null };
export type RequestOptions = { method?: "GET" | "HEAD" | "POST"; headers?: Record<string, string>; body?: string; maxBytes?: number; timeoutMs?: number };

function request(url: URL, o: RequestOptions = {}): Promise<Page> {
  const max = o.maxBytes ?? MAX_BYTES;
  const timeout = o.timeoutMs ?? TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const headers = { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", ...o.headers, ...(o.body != null && { "Content-Length": String(Buffer.byteLength(o.body)) }) };
    const req = mod.request(url, { method: o.method ?? "GET", lookup: guardedLookup, headers, timeout, agent: false }, (res) => {
      let certDaysLeft: number | null = null;
      const sock = res.socket as TLSSocket;
      if (typeof sock.getPeerCertificate === "function") {
        const to = sock.getPeerCertificate()?.valid_to;
        if (to) certDaysLeft = Math.floor((Date.parse(to) - Date.now()) / 864e5);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      let truncated = false;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > max) { truncated = true; res.destroy(); return; }
        chunks.push(c);
      });
      const done = () => {
        const bytes = Buffer.concat(chunks);
        resolve({ url, status: res.statusCode ?? 0, headers: res.headers, body: bytes.toString("utf8"), bytes, truncated, certDaysLeft });
      };
      res.on("end", done);
      res.on("close", done);
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })), timeout);
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
    req.on("close", () => clearTimeout(timer));
    if (o.body != null) req.write(o.body);
    req.end();
  });
}

async function follow(start: URL, o: RequestOptions = {}): Promise<Page> {
  let url = start;
  let opts = o;
  for (let i = 0; ; i++) {
    const page = await request(url, opts);
    const loc = page.headers.location;
    if (page.status >= 300 && page.status < 400 && loc) {
      if (i >= MAX_REDIRECTS) throw Object.assign(new Error("too many redirects"), { code: "EREDIRECTS" });
      const next = normaliseWebsite(new URL(loc, url).toString()); // re-checks scheme, port and host on every hop
      // Credentials never follow a redirect to another site, or from HTTPS to HTTP.
      if (next.origin !== url.origin && opts.headers) opts = { ...opts, headers: Object.fromEntries(Object.entries(opts.headers).filter(([k]) => !/^(authorization|cookie)$/i.test(k))) };
      url = next;
      continue;
    }
    return page;
  }
}

/**
 * The one way the audit talks to someone else's server: the address guard, timeouts and size
 * cap apply. GETs follow up to 3 redirects (each re-checked); other methods don't follow any.
 */
export async function guardedFetch(raw: string, o: RequestOptions = {}): Promise<Page> {
  const url = normaliseWebsite(raw);
  return (o.method ?? "GET") === "GET" ? follow(url, o) : request(url, o);
}

const why = (e: unknown) => {
  const code = (e as { code?: string })?.code;
  if (e instanceof WebsiteError) return e.message;
  if (code === "EBLOCKED") return "That address isn’t a public website.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "We couldn’t find that website. Check the address.";
  if (code === "ETIMEDOUT") return "The site took too long to respond.";
  if (code === "EREDIRECTS") return "The site redirected too many times.";
  return "We couldn’t load the site.";
};

// ---------- crawling for SEO ----------
const MAX_PAGES = 10;
const MAX_LINK_CHECKS = 25;
const CRAWL_BUDGET_MS = 15_000;
const isHtml = (p: Page) => /html/i.test(String(p.headers["content-type"] ?? "text/html"));
const quiet = <T,>(p: Promise<T>) => p.catch(() => null);

async function inBatches<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

/** robots.txt and the sitemap. */
async function siteFiles(origin: string, timeoutMs: () => number) {
  const robotsPage = await quiet(guardedFetch(origin + "robots.txt", { timeoutMs: timeoutMs(), maxBytes: 200_000 }));
  const robotsTxt = robotsPage && robotsPage.status < 400 && !/html/i.test(String(robotsPage.headers["content-type"] ?? "")) ? robotsPage.body : null;
  // Couldn't fetch it at all: say nothing rather than report it missing.
  const robots: SeoReport["robots"] = robotsTxt == null ? (robotsPage ? "missing" : "ok") : robotsBlocksAll(robotsTxt) ? "blocks_all" : "ok";
  let sitemap: string | null = null;
  for (const cand of [robotsTxt ? sitemapFromRobots(robotsTxt) : null, origin + "sitemap.xml", origin + "sitemap_index.xml"]) {
    if (!cand || sitemap) continue;
    const sm = await quiet(guardedFetch(cand, { timeoutMs: timeoutMs(), maxBytes: 300_000 }));
    if (sm && sm.status < 400 && /<(urlset|sitemapindex)\b/i.test(sm.body)) sitemap = sm.url.toString();
  }
  return { robots, sitemap };
}

/** Open up to 10 pages of the site (home page first), check robots.txt, the sitemap and links. ~20 seconds at most. */
export async function crawlSeo(home: Page): Promise<SeoReport> {
  const started = Date.now();
  const left = () => CRAWL_BUDGET_MS + 5_000 - (Date.now() - started);
  const timeoutMs = () => Math.max(1000, Math.min(6000, left()));
  const filesP = siteFiles(new URL("/", home.url).toString(), timeoutMs);
  const pages: SeoPage[] = [analyseSeoPage(home.body, home.url.toString(), home.status)];
  const seen = new Set<string>([home.url.toString()]);
  const status = new Map<string, number>([[home.url.toString(), home.status]]);
  const queue = [...pages[0].internalLinks];
  while (pages.length < MAX_PAGES && queue.length && Date.now() - started < CRAWL_BUDGET_MS) {
    const batch: string[] = [];
    while (batch.length < Math.min(4, MAX_PAGES - pages.length) && queue.length) {
      const u = queue.shift()!;
      if (!seen.has(u)) {
        seen.add(u);
        batch.push(u);
      }
    }
    const got = await Promise.all(batch.map(async (u) => ({ u, p: await quiet(guardedFetch(u, { timeoutMs: timeoutMs() })) })));
    for (const { u, p } of got) {
      if (!p) continue;
      status.set(u, p.status);
      if (p.status < 400 && isHtml(p) && !p.truncated) {
        const sp = analyseSeoPage(p.body, p.url.toString(), p.status);
        pages.push(sp);
        for (const l of sp.internalLinks) if (!seen.has(l)) queue.push(l);
      }
    }
  }

  // Links we didn't open: a quick check that each one answers (up to 25).
  const linkFrom = new Map<string, string>();
  for (const p of pages) for (const l of p.internalLinks) if (!linkFrom.has(l)) linkFrom.set(l, p.url);
  const unchecked = [...linkFrom.keys()].filter((l) => !status.has(l)).slice(0, MAX_LINK_CHECKS);
  await inBatches(unchecked, 5, async (u) => {
    if (left() < 1000) return;
    let r = await quiet(guardedFetch(u, { method: "HEAD", timeoutMs: timeoutMs() }));
    if (r && (r.status === 405 || r.status === 501 || (r.status >= 300 && r.status < 400))) r = await quiet(guardedFetch(u, { timeoutMs: timeoutMs(), maxBytes: 50_000 }));
    if (r) status.set(u, r.status);
  });
  const broken = [...linkFrom.entries()].filter(([u]) => (status.get(u) ?? 0) >= 400).map(([url, from]) => ({ url, from, status: status.get(url)! }));
  const { robots, sitemap } = await filesP;
  const issues = seoIssues({ pages, robots, sitemap, broken }).slice(0, 400);
  return {
    pages: pages.map((p) => ({ url: p.url, status: p.status, title: p.title })),
    issues,
    robots,
    sitemap,
    notCrawled: new Set(queue.filter((u) => !seen.has(u))).size,
  };
}

/** The registrable part of the host, near enough for DNS records (drops a leading "www."). */
const mailDomain = (host: string) => host.replace(/^www\./i, "");

export async function checkDns(host: string): Promise<WebsiteResult["dns"]> {
  const d = mailDomain(host);
  const r = new dns.promises.Resolver({ timeout: 4000, tries: 2 });
  const txt = (name: string) => r.resolveTxt(name).then((rows) => rows.map((x) => x.join(""))).catch(() => [] as string[]);
  const [mx, root, dmarc] = await Promise.all([r.resolveMx(d).then((x) => x.length > 0).catch(() => false), txt(d), txt(`_dmarc.${d}`)]);
  return { mx, spf: root.find((t) => /^v=spf1/i.test(t)) ?? null, dmarc: dmarc.find((t) => /^v=DMARC1/i.test(t)) ?? null };
}

/** Run every website check we can. Never throws: problems come back in `error`. */
export async function checkWebsite(raw: string, companyNumber: string | null): Promise<WebsiteResult> {
  let url: URL;
  try {
    url = normaliseWebsite(raw);
  } catch (e) {
    return { url: raw, error: why(e), https: false, certDaysLeft: null, hsts: false, html: null, dns: null, seo: null };
  }
  const dnsP = checkDns(url.hostname);
  let page: Page | null = null;
  let error: string | null = null;
  // One retry on a DNS failure: lookups sometimes fail briefly when the server is busy.
  const fetchHome = (u: URL) =>
    follow(u).catch(async (e) => {
      if (!["ENOTFOUND", "EAI_AGAIN"].includes((e as { code?: string }).code ?? "")) throw e;
      await new Promise((r) => setTimeout(r, 750));
      return follow(u);
    });
  try {
    page = await fetchHome(new URL(url.toString().replace(/^http:/, "https:")));
  } catch (e) {
    if ((e as { code?: string }).code === "EBLOCKED") error = why(e);
    else
      try {
        page = await follow(new URL(url.toString().replace(/^https:/, "http:")));
      } catch (e2) {
        error = why(e2);
      }
  }
  if (page && page.status >= 400) error = `The site answered with an error (${page.status}).`;
  const html = page && isHtml(page);
  const [dnsResult, seo] = await Promise.all([
    error === "That address isn’t a public website." ? null : dnsP,
    page && html && !error ? crawlSeo(page).catch((e) => (console.error("seo crawl failed", e), null)) : null,
  ]);
  const isHtmlPage = html;
  return {
    url: page?.url.toString() ?? url.toString(),
    error: error ?? (page && !isHtmlPage ? "The address isn’t a web page." : null),
    https: page?.url.protocol === "https:",
    certDaysLeft: page?.url.protocol === "https:" ? page.certDaysLeft : null,
    hsts: Boolean(page?.headers["strict-transport-security"]),
    html: page && !error && isHtmlPage ? analyseHtml(page.body, companyNumber) : null,
    dns: dnsResult,
    seo,
  };
}
