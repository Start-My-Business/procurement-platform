// SEO checks from crawling the owner's website: what each page has, and the issues across the
// site. Pure functions, unit tested; the crawling itself is in website.ts.
import type { Severity } from "./domain";

export type SeoPage = {
  url: string;
  status: number;
  title: string | null;
  description: string | null;
  h1Count: number;
  images: number;
  /** Absolute addresses of images with no alt attribute (decorative alt="" counts as set). */
  imagesMissingAlt: string[];
  canonical: string | null;
  noindex: boolean;
  lang: string | null;
  ogTitle: boolean;
  ogImage: boolean;
  wordCount: number;
  /** Links to other pages on the same site, absolute, without #fragments. */
  internalLinks: string[];
};

export type SeoKind =
  | "title_missing" | "title_length" | "title_duplicate"
  | "description_missing" | "description_length" | "description_duplicate"
  | "h1_missing" | "h1_multiple" | "alt_missing" | "canonical_missing" | "noindex"
  | "lang_missing" | "social_missing" | "thin_content" | "broken_link"
  | "robots_missing" | "robots_blocks_all" | "sitemap_missing";

export type SeoIssue = {
  kind: SeoKind;
  /** The page it's on (null for site-wide issues). */
  page: string | null;
  detail: string;
  severity: Severity;
  /** Issues an AI connector may fix safely (docs/DECISIONS.md, P3-19). */
  fix?: { type: "alt_text"; imageUrl: string };
};

export type SeoReport = {
  pages: { url: string; status: number; title: string | null }[];
  issues: SeoIssue[];
  robots: "ok" | "missing" | "blocks_all";
  sitemap: string | null;
  /** Pages we found links to but didn't open (crawl limit). */
  notCrawled: number;
};

export const SEO_LABEL: Record<SeoKind, string> = {
  title_missing: "Page title missing",
  title_length: "Page title too short or too long",
  title_duplicate: "Same page title on several pages",
  description_missing: "Meta description missing",
  description_length: "Meta description too short or too long",
  description_duplicate: "Same meta description on several pages",
  h1_missing: "No main heading (H1)",
  h1_multiple: "More than one main heading (H1)",
  alt_missing: "Image without alt text",
  canonical_missing: "No canonical link",
  noindex: "Page hidden from search engines (noindex)",
  lang_missing: "Page language not set",
  social_missing: "No social sharing preview (Open Graph)",
  thin_content: "Very little text on the page",
  broken_link: "Broken link",
  robots_missing: "No robots.txt",
  robots_blocks_all: "robots.txt blocks all search engines",
  sitemap_missing: "No XML sitemap",
};

const safeChar = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ");
const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => safeChar(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => safeChar(parseInt(n, 16))).replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : null;
};
const metaContent = (html: string, test: (tag: string) => boolean) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) if (test(tag)) return attr(tag, "content");
  return null;
};
const abs = (href: string, base: string) => {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
};
const SKIP_LINK = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp4|mp3|css|js|xml|ico)(\?|$)/i;
const sameSite = (a: string, b: string) => new URL(a).hostname.replace(/^www\./, "") === new URL(b).hostname.replace(/^www\./, "");

export function analyseSeoPage(html: string, url: string, status = 200): SeoPage {
  const body = html.replace(/<!--[\s\S]*?-->/g, " ");
  const text = decode(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<[^>]+>/g, " "));
  const title = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const imgs = body.match(/<img\b[^>]*>/gi) ?? [];
  const links = new Set<string>();
  for (const a of body.match(/<a\b[^>]*>/gi) ?? []) {
    const href = attr(a, "href");
    const u = href && !/^(mailto|tel|javascript):/i.test(href) ? abs(href, url) : null;
    if (u && sameSite(u, url) && !SKIP_LINK.test(u) && u !== url) links.add(u);
  }
  const canonicalTag = (body.match(/<link\b[^>]*>/gi) ?? []).find((t) => /rel\s*=\s*["']?canonical/i.test(t));
  const robots = metaContent(body, (t) => /name\s*=\s*["']?robots/i.test(t)) ?? "";
  return {
    url,
    status,
    title: title ? decode(title).slice(0, 300) || null : null,
    description: metaContent(body, (t) => /name\s*=\s*["']?description["'\s>]/i.test(t))?.slice(0, 500) || null,
    h1Count: (body.match(/<h1\b/gi) ?? []).length,
    images: imgs.length,
    imagesMissingAlt: [...new Set(imgs.filter((t) => attr(t, "alt") == null).map((t) => abs(attr(t, "src") ?? attr(t, "data-src") ?? "", url)).filter((s): s is string => Boolean(s) && !s!.startsWith("data:")))],
    canonical: canonicalTag ? abs(attr(canonicalTag, "href") ?? "", url) : null,
    noindex: /noindex/i.test(robots),
    lang: body.match(/<html\b[^>]*>/i)?.[0] ? attr(body.match(/<html\b[^>]*>/i)![0], "lang") : null,
    ogTitle: metaContent(body, (t) => /property\s*=\s*["']?og:title/i.test(t)) != null,
    ogImage: metaContent(body, (t) => /property\s*=\s*["']?og:image/i.test(t)) != null,
    wordCount: text ? text.split(" ").filter((w) => /\w/.test(w)).length : 0,
    internalLinks: [...links],
  };
}

/** Does robots.txt block every crawler from the whole site? */
export function robotsBlocksAll(txt: string): boolean {
  let star = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [k, ...v] = line.split(":");
    const key = k?.trim().toLowerCase();
    const val = v.join(":").trim();
    if (key === "user-agent") star = val === "*";
    else if (star && key === "disallow" && val === "/") return true;
  }
  return false;
}

const short = (u: string) => {
  const x = new URL(u);
  return x.pathname === "/" && !x.search ? "Home page" : x.pathname + x.search;
};

/** Every SEO issue across the crawled pages, in a stable order (home page first). */
export function seoIssues(input: { pages: SeoPage[]; robots: SeoReport["robots"]; sitemap: string | null; broken: { url: string; status: number; from: string }[] }): SeoIssue[] {
  const out: SeoIssue[] = [];
  const ok = input.pages.filter((p) => p.status < 400);
  const home = ok[0]?.url;
  const titles = new Map<string, string[]>();
  const descs = new Map<string, string[]>();
  const altSeen = new Set<string>();
  for (const p of ok) {
    const where = short(p.url);
    if (!p.title) out.push({ kind: "title_missing", page: p.url, severity: "high", detail: `${where} has no <title>. It’s what search results show as the link.` });
    else {
      if (p.title.length < 15 || p.title.length > 65) out.push({ kind: "title_length", page: p.url, severity: "low", detail: `${where}: “${p.title.slice(0, 80)}” is ${p.title.length} characters. Aim for 15 to 65.` });
      titles.set(p.title, [...(titles.get(p.title) ?? []), p.url]);
    }
    if (!p.description) out.push({ kind: "description_missing", page: p.url, severity: "medium", detail: `${where} has no meta description, so search engines pick their own snippet.` });
    else {
      if (p.description.length < 50 || p.description.length > 165) out.push({ kind: "description_length", page: p.url, severity: "low", detail: `${where}: the meta description is ${p.description.length} characters. Aim for 50 to 165.` });
      descs.set(p.description, [...(descs.get(p.description) ?? []), p.url]);
    }
    if (p.h1Count === 0) out.push({ kind: "h1_missing", page: p.url, severity: "medium", detail: `${where} has no main heading (H1).` });
    if (p.h1Count > 1) out.push({ kind: "h1_multiple", page: p.url, severity: "low", detail: `${where} has ${p.h1Count} main headings (H1). Use one.` });
    for (const img of p.imagesMissingAlt) {
      if (altSeen.has(img)) continue;
      altSeen.add(img);
      out.push({ kind: "alt_missing", page: p.url, severity: "low", detail: `${where}: ${img.split("/").pop()?.split("?")[0] || img} has no alt text, so screen readers and search engines can’t tell what it shows.`, fix: { type: "alt_text", imageUrl: img } });
    }
    if (!p.canonical) out.push({ kind: "canonical_missing", page: p.url, severity: "low", detail: `${where} doesn’t say which address is the main one (canonical link).` });
    if (p.noindex) out.push({ kind: "noindex", page: p.url, severity: p.url === home ? "high" : "medium", detail: `${where} tells search engines not to list it.` });
    if (!p.lang) out.push({ kind: "lang_missing", page: p.url, severity: "low", detail: `${where} doesn’t declare its language.` });
    if (!p.ogTitle || !p.ogImage) out.push({ kind: "social_missing", page: p.url, severity: "low", detail: `${where} has no ${!p.ogTitle && !p.ogImage ? "Open Graph title or image" : !p.ogTitle ? "Open Graph title" : "Open Graph image"}, so shared links show a plain preview.` });
    if (p.wordCount < 200) out.push({ kind: "thin_content", page: p.url, severity: "low", detail: `${where} has about ${p.wordCount} words. Search engines rank pages with more useful text higher.` });
  }
  for (const [t, urls] of titles) if (urls.length > 1) out.push({ kind: "title_duplicate", page: urls[1], severity: "medium", detail: `${urls.length} pages share the title “${t.slice(0, 80)}”: ${urls.map(short).join(", ")}.` });
  for (const [, urls] of descs) if (urls.length > 1) out.push({ kind: "description_duplicate", page: urls[1], severity: "low", detail: `${urls.length} pages share the same meta description: ${urls.map(short).join(", ")}.` });
  for (const b of input.broken) out.push({ kind: "broken_link", page: b.from, severity: "medium", detail: `${short(b.from)} links to ${short(b.url)}, which answers ${b.status || "nothing"}.` });
  if (input.robots === "missing") out.push({ kind: "robots_missing", page: null, severity: "low", detail: "No robots.txt file. It tells search engines what to crawl and where your sitemap is." });
  if (input.robots === "blocks_all") out.push({ kind: "robots_blocks_all", page: null, severity: "high", detail: "robots.txt tells every search engine not to crawl the site." });
  if (!input.sitemap) out.push({ kind: "sitemap_missing", page: null, severity: "low", detail: "No XML sitemap found (checked /sitemap.xml, /sitemap_index.xml and robots.txt)." });
  return out;
}

/** The sitemap address listed in robots.txt, if any. */
export const sitemapFromRobots = (txt: string) => txt.match(/^\s*sitemap\s*:\s*(\S+)/im)?.[1] ?? null;

/**
 * A starting point for alt text without Claude: the image's file name, if it reads like words
 * ("team-photo-1024x683.jpg" → "Team photo"). Empty for camera names like IMG_1234, so the owner
 * types it.
 */
export function altFromFileName(url: string): string {
  let file = "";
  try {
    file = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return "";
  }
  const words = file
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/-\d+x\d+$/, "")
    .replace(/-(scaled|rotated|e\d{10,})$/, "")
    .replace(/[-_+.]+/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cameraName = /^(img|dsc|dscn|pxl|photo|image|screenshot|whatsapp image|untitled)( |$)/i.test(words) && words.split(" ").length < 3;
  const tooFewLetters = words.replace(/[^a-z]/gi, "").length < 3;
  const codeLike = !words.includes(" ") && /[a-z]\d|\d[a-z]/i.test(words); // e.g. a8f3e2c1
  if (!words || cameraName || tooFewLetters || codeLike) return "";
  return (words[0].toUpperCase() + words.slice(1).toLowerCase()).slice(0, 125);
}
