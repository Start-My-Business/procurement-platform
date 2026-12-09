// The WordPress connector: adds missing image alt text through the site's own REST API, using
// an application password the owner creates (and can revoke) in WordPress. It only ever:
//   - sets a media item's alt text when it's empty;
//   - adds an alt attribute to an <img> tag that has none, in a page's or post's content.
// It never changes anything else, and every change records exactly what it replaced, so it can
// be undone. docs/DECISIONS.md P3-19, P3-21. The transport is injectable for tests.
import { guardedFetch, type RequestOptions } from "./website";

export type HttpResponse = { status: number; body: string; headers: Record<string, string | string[] | undefined> };
export type Http = (url: string, o: RequestOptions) => Promise<HttpResponse>;
export const defaultHttp: Http = async (url, o) => {
  const p = await guardedFetch(url, { maxBytes: 3_000_000, timeoutMs: 10_000, ...o });
  return { status: p.status, body: p.body, headers: p.headers };
};

export type WpCreds = { site: string; api: string; username: string; password: string };
/** One change made on the site. For media, before/after are the alt text; for content, the whole <img> tag. */
export type WpTarget = { type: "media" | "pages" | "posts"; id: number; before: string; after: string };

export class WpError extends Error {}

const host = (u: string) => new URL(u).hostname.toLowerCase().replace(/^www\./, "");
export const sameSite = (a: string, b: string) => {
  try {
    return host(a) === host(b);
  } catch {
    return false;
  }
};

/** The site address as the owner typed it: HTTPS only, no query or fragment, no trailing slash. */
export function normaliseSite(raw: string): string {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new WpError("Enter your website address, like https://example.co.uk.");
  }
  if (u.protocol !== "https:") throw new WpError("The website must use HTTPS, so the password is never sent in the clear.");
  if (u.username || u.password || u.port) throw new WpError("Enter just the website address.");
  return `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
}

/** Build a REST address under the API root, which is either /wp-json/ or /?rest_route=/. */
export function route(api: string, path: string, params: Record<string, string | number> = {}): string {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  if (api.includes("rest_route=")) return `${api.replace(/\/?$/, "/")}${path}${qs ? `&${qs}` : ""}`;
  return `${api.replace(/\/?$/, "/")}${path}${qs ? `?${qs}` : ""}`;
}

const authHeaders = (c: Pick<WpCreds, "username" | "password">) => ({
  Authorization: "Basic " + Buffer.from(`${c.username}:${c.password.replace(/\s+/g, "")}`).toString("base64"),
  Accept: "application/json",
});

function json<T>(r: HttpResponse): T {
  try {
    return JSON.parse(r.body) as T;
  } catch {
    throw new WpError("WordPress didn’t answer as expected. Is the REST API turned on?");
  }
}

async function call<T>(http: Http, c: WpCreds, method: "GET" | "POST", path: string, params: Record<string, string | number> = {}, body?: object): Promise<T> {
  const r = await http(route(c.api, path, params), {
    method,
    headers: { ...authHeaders(c), ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (r.status === 401 || r.status === 403) throw new WpError("WordPress didn’t accept the username and application password. They may have been revoked.");
  if (r.status === 404) throw new WpError("WordPress couldn’t find that item. It may have been deleted.");
  if (r.status >= 400) throw new WpError(`WordPress answered with an error (${r.status}).`);
  return json<T>(r);
}

/** Find the REST API root, from the Link header WordPress sends, or the usual addresses. */
export async function discoverApi(site: string, http: Http = defaultHttp): Promise<string> {
  const home = await http(site + "/", { method: "GET" }).catch(() => null);
  const link = [home?.headers.link].flat().filter(Boolean).join(",");
  const found = link.match(/<([^>]+)>\s*;\s*rel="https:\/\/api\.w\.org\/"/)?.[1];
  // Credentials only ever go to the same site.
  if (found && sameSite(found, site) && found.startsWith("https://")) return found;
  for (const api of [`${site}/wp-json/`, `${site}/?rest_route=/`]) {
    const r = await http(api, { method: "GET", headers: { Accept: "application/json" } }).catch(() => null);
    if (r && r.status < 400) {
      try {
        const j = JSON.parse(r.body) as { namespaces?: string[] };
        if (j.namespaces?.includes("wp/v2")) return api;
      } catch {
        /* not the API */
      }
    }
  }
  throw new WpError("We couldn’t find WordPress at that address. Check it’s the site’s home page, and that the REST API isn’t blocked.");
}

type WpUser = { id: number; name: string; capabilities?: Record<string, boolean> };

/** Check the login works and can edit pages and media. Returns the WordPress user's display name. */
export async function verifyWp(c: WpCreds, http: Http = defaultHttp): Promise<string> {
  const me = await call<WpUser>(http, c, "GET", "wp/v2/users/me", { context: "edit" });
  const caps = me.capabilities ?? {};
  if (!caps.upload_files || !caps.edit_others_posts || !caps.edit_pages) {
    throw new WpError("That WordPress user can’t edit other people’s pages and media. Use an Editor or Administrator account.");
  }
  return me.name;
}

// ---------- finding an image ----------
/** Compare image addresses ignoring http/https, www and query strings. */
export const sameImage = (a: string, b: string) => {
  const k = (u: string) => {
    try {
      const x = new URL(u);
      return host(u) + decodeURIComponent(x.pathname);
    } catch {
      return u;
    }
  };
  return k(a) === k(b);
};

/** The search term for an image: its file name without the size suffix WordPress adds, or the extension. */
export function imageSearchTerm(url: string): string {
  const file = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  return file.replace(/\.[a-z0-9]+$/i, "").replace(/-\d+x\d+$/, "").replace(/-(scaled|rotated|e\d{10,})$/, "").slice(0, 80);
}

const IMG = /<img\b[^>]*>/gi;
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
const hasAlt = (tag: string) => attr(tag, "alt") != null;
const srcOf = (tag: string) => {
  const m = attr(tag, "src");
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").replace(/&amp;/g, "&") : null;
};

/** <img> tags in some HTML that show this image and have no alt attribute. */
export function tagsWithoutAlt(html: string, imageUrl: string, base: string): string[] {
  return [...new Set((html.match(IMG) ?? []).filter((t) => {
    const src = srcOf(t);
    if (!src || hasAlt(t)) return false;
    try {
      return sameImage(new URL(src, base).toString(), imageUrl);
    } catch {
      return false;
    }
  }))];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The same tag with an alt attribute added. Nothing else in the tag changes. */
export function withAlt(tag: string, alt: string): string {
  if (hasAlt(tag)) throw new WpError("That image already has alt text.");
  return tag.replace(/^<img\b/i, `<img alt="${esc(alt)}"`);
}

/** Alt text WordPress and screen readers will accept: one line, no markup, at most 125 characters. */
export function cleanAlt(s: string): string {
  return s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 125);
}

type WpMedia = { id: number; source_url: string; alt_text: string; media_details?: { sizes?: Record<string, { source_url: string }> } };
type WpContent = { id: number; link: string; content: { raw?: string } };

/** Where an image lives in WordPress: the media item, and pages or posts that show it without alt text. */
export async function findImage(c: WpCreds, imageUrl: string, http: Http = defaultHttp) {
  const search = imageSearchTerm(imageUrl);
  if (!search) return { media: null, content: [] as { type: "pages" | "posts"; id: number; tags: string[] }[] };
  const media = await call<WpMedia[]>(http, c, "GET", "wp/v2/media", { search, per_page: 20, context: "edit" });
  const m = media.find((x) => sameImage(x.source_url, imageUrl) || Object.values(x.media_details?.sizes ?? {}).some((s) => sameImage(s.source_url, imageUrl))) ?? null;
  const content: { type: "pages" | "posts"; id: number; tags: string[] }[] = [];
  for (const type of ["pages", "posts"] as const) {
    const items = await call<WpContent[]>(http, c, "GET", `wp/v2/${type}`, { search, per_page: 10, context: "edit", _fields: "id,link,content" });
    for (const it of items) {
      const tags = tagsWithoutAlt(it.content.raw ?? "", imageUrl, c.site + "/");
      if (tags.length) content.push({ type, id: it.id, tags });
    }
  }
  return { media: m && { id: m.id, alt: m.alt_text ?? "" }, content };
}

/** What would change to give an image this alt text. Empty when WordPress doesn't hold the image. */
export function planAltFix(found: Awaited<ReturnType<typeof findImage>>, alt: string): WpTarget[] {
  const out: WpTarget[] = [];
  if (found.media && !found.media.alt.trim()) out.push({ type: "media", id: found.media.id, before: found.media.alt, after: alt });
  for (const c of found.content) for (const tag of c.tags) out.push({ type: c.type, id: c.id, before: tag, after: withAlt(tag, alt) });
  return out;
}

// ---------- making and undoing changes ----------
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

/** Make one change, but only if the site still has exactly what we expect to replace. */
async function swap(c: WpCreds, t: WpTarget, from: string, to: string, http: Http): Promise<boolean> {
  if (t.type === "media") {
    const m = await call<WpMedia>(http, c, "GET", `wp/v2/media/${t.id}`, { context: "edit" });
    if ((m.alt_text ?? "") !== from) return false;
    await call(http, c, "POST", `wp/v2/media/${t.id}`, {}, { alt_text: to });
    return true;
  }
  const p = await call<WpContent>(http, c, "GET", `wp/v2/${t.type}/${t.id}`, { context: "edit", _fields: "id,link,content" });
  const raw = p.content.raw ?? "";
  if (count(raw, from) < 1) return false;
  await call(http, c, "POST", `wp/v2/${t.type}/${t.id}`, {}, { content: raw.split(from).join(to) });
  return true;
}

/** Apply every change, or none: if one fails, the ones already made are put back. */
export async function applyTargets(c: WpCreds, targets: WpTarget[], http: Http = defaultHttp): Promise<void> {
  const done: WpTarget[] = [];
  try {
    for (const t of targets) {
      if (!(await swap(c, t, t.before, t.after, http))) throw new WpError("The page changed in WordPress since we looked. Suggest the fix again.");
      done.push(t);
    }
  } catch (e) {
    for (const t of done.reverse()) await swap(c, t, t.after, t.before, http).catch(() => false);
    throw e;
  }
}

/** Put back what each change replaced, unless someone has changed it again since. */
export async function undoTargets(c: WpCreds, targets: WpTarget[], http: Http = defaultHttp): Promise<{ undone: number; skipped: number }> {
  let undone = 0;
  let skipped = 0;
  for (const t of [...targets].reverse()) {
    if (await swap(c, t, t.after, t.before, http)) undone++;
    else skipped++;
  }
  return { undone, skipped };
}

// ---------- one-click connection: WordPress's "Authorise application" screen ----------
// WordPress 5.6+ lets a signed-in user approve an app: it creates an application password and
// sends it back to our success address. We find that screen from the REST index, never on
// another site. docs/DECISIONS.md P3-25.
type WpIndex = { authentication?: { "application-passwords"?: { endpoints?: { authorization?: string } } } };

/** The site's approval screen, or null if application passwords are turned off there. */
export async function authorizeEndpoint(site: string, http: Http = defaultHttp): Promise<{ api: string; authorize: string | null }> {
  const api = await discoverApi(site, http);
  const r = await http(api, { method: "GET", headers: { Accept: "application/json" } }).catch(() => null);
  let found: string | undefined;
  try {
    found = r && r.status < 400 ? (JSON.parse(r.body) as WpIndex).authentication?.["application-passwords"]?.endpoints?.authorization : undefined;
  } catch {
    found = undefined;
  }
  const ok = found && found.startsWith("https://") && sameSite(found, site);
  return { api, authorize: ok ? found! : null };
}

/** The address that asks the owner to approve SMB in their WordPress. */
export function authorizeLink(endpoint: string, o: { appName: string; appId: string; successUrl: string; rejectUrl: string }): string {
  const u = new URL(endpoint);
  u.searchParams.set("app_name", o.appName);
  u.searchParams.set("app_id", o.appId);
  u.searchParams.set("success_url", o.successUrl);
  u.searchParams.set("reject_url", o.rejectUrl);
  return u.toString();
}

/** SMB's fixed app id in WordPress's list of application passwords. */
export const SMB_WP_APP_ID = "5b1d6c1e-8f0a-4d2b-9a57-3c7e5f2a9b10";
