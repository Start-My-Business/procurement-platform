import { describe, expect, it } from "vitest";
import * as SEO from "./seo";
import { analyseSeoPage, robotsBlocksAll, seoIssues, sitemapFromRobots, type SeoPage } from "./seo";
import { fixableIssues, fixBudget, seoChecks } from "./domain";

const GOOD = `<!doctype html><html lang="en-GB"><head>
<title>Acme Plumbing | Emergency plumbers in Leeds</title>
<meta name="description" content="Acme Plumbing fixes leaks, boilers and blocked drains across Leeds, seven days a week. Call for a free quote.">
<link rel="canonical" href="https://acme.example/">
<meta property="og:title" content="Acme Plumbing"><meta property="og:image" content="/og.png">
</head><body><h1>Plumbers in Leeds</h1>
<img src="/logo.png" alt="Acme Plumbing logo"><img src="/divider.png" alt="">
<p>${"word ".repeat(250)}</p>
<a href="/services">Services</a><a href="https://www.acme.example/contact#form">Contact</a>
<a href="https://other.example/">Elsewhere</a><a href="mailto:hi@acme.example">Email</a><a href="/brochure.pdf">PDF</a>
</body></html>`;

const page = (o: Partial<SeoPage> = {}): SeoPage => ({
  url: "https://acme.example/", status: 200, title: "Acme Plumbing | Emergency plumbers in Leeds",
  description: "Acme Plumbing fixes leaks, boilers and blocked drains across Leeds, seven days a week.",
  h1Count: 1, images: 1, imagesMissingAlt: [], canonical: "https://acme.example/", noindex: false, lang: "en",
  ogTitle: true, ogImage: true, wordCount: 400, internalLinks: [], ...o,
});

describe("analyseSeoPage", () => {
  it("reads the SEO facts of a well-made page", () => {
    const p = analyseSeoPage(GOOD, "https://acme.example/");
    expect(p.title).toBe("Acme Plumbing | Emergency plumbers in Leeds");
    expect(p.description).toMatch(/^Acme Plumbing fixes/);
    expect(p.h1Count).toBe(1);
    expect(p.images).toBe(2);
    expect(p.imagesMissingAlt).toEqual([]); // alt="" is a deliberate decorative image
    expect(p.canonical).toBe("https://acme.example/");
    expect(p.lang).toBe("en-GB");
    expect(p.ogTitle && p.ogImage).toBe(true);
    expect(p.wordCount).toBeGreaterThan(250);
    expect(p.noindex).toBe(false);
  });

  it("keeps same-site page links only, without fragments, files or other sites", () => {
    expect(analyseSeoPage(GOOD, "https://acme.example/").internalLinks.sort()).toEqual(["https://acme.example/services", "https://www.acme.example/contact"]);
  });

  it("finds images with no alt attribute, as absolute addresses", () => {
    const p = analyseSeoPage(`<img src="/a.jpg"><img src="b.png?x=1"><img src="/a.jpg"><img src="data:image/png;base64,xx">`, "https://acme.example/about/");
    expect(p.imagesMissingAlt).toEqual(["https://acme.example/a.jpg", "https://acme.example/about/b.png?x=1"]);
  });

  it("spots noindex and ignores commented-out markup", () => {
    expect(analyseSeoPage(`<meta name="robots" content="noindex, follow">`, "https://a.example/").noindex).toBe(true);
    expect(analyseSeoPage(`<!-- <title>Old</title> -->`, "https://a.example/").title).toBeNull();
    expect(analyseSeoPage(`<title>News &#124; Fish &amp; Chips &#x2013; Leeds</title>`, "https://a.example/").title).toBe("News | Fish & Chips – Leeds");
  });
});

describe("robots.txt", () => {
  it("only counts a block on every crawler", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /")).toBe(true);
    expect(robotsBlocksAll("User-agent: *\nDisallow: /wp-admin/")).toBe(false);
    expect(robotsBlocksAll("User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow:")).toBe(false);
    expect(robotsBlocksAll("User-agent: * # all\nDisallow: / # everything")).toBe(true);
  });
  it("finds the sitemap line", () => {
    expect(sitemapFromRobots("User-agent: *\nSitemap: https://a.example/sitemap_index.xml")).toBe("https://a.example/sitemap_index.xml");
    expect(sitemapFromRobots("User-agent: *")).toBeNull();
  });
});

describe("seoIssues", () => {
  const none = { robots: "ok" as const, sitemap: "https://acme.example/sitemap.xml", broken: [] };

  it("finds nothing on a good site", () => {
    expect(seoIssues({ pages: [page()], ...none })).toEqual([]);
  });

  it("lists each problem with its page and severity", () => {
    const issues = seoIssues({
      pages: [page({ title: null, description: null, h1Count: 0, canonical: null, lang: null, ogImage: false, wordCount: 50, noindex: true })],
      robots: "missing", sitemap: null, broken: [{ url: "https://acme.example/old", status: 404, from: "https://acme.example/" }],
    });
    const kinds = Object.fromEntries(issues.map((i) => [i.kind, i.severity]));
    expect(kinds).toEqual({
      title_missing: "high", description_missing: "medium", h1_missing: "medium", canonical_missing: "low", noindex: "high",
      lang_missing: "low", social_missing: "low", thin_content: "low", broken_link: "medium", robots_missing: "low", sitemap_missing: "low",
    });
    expect(issues.find((i) => i.kind === "broken_link")?.detail).toBe("Home page links to /old, which answers 404.");
  });

  it("counts each image once across pages and marks it fixable", () => {
    const img = "https://acme.example/team.jpg";
    const issues = seoIssues({ pages: [page({ imagesMissingAlt: [img] }), page({ url: "https://acme.example/about", title: "About Acme Plumbing in Leeds", description: "About us: a family firm of plumbers working across Leeds since 1998.", imagesMissingAlt: [img] })], ...none });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "alt_missing", fix: { type: "alt_text", imageUrl: img } });
  });

  it("spots duplicate titles and descriptions, and lengths", () => {
    const issues = seoIssues({ pages: [page(), page({ url: "https://acme.example/b" }), page({ url: "https://acme.example/c", title: "Hi", description: "Short." })], ...none });
    expect(issues.map((i) => i.kind).sort()).toEqual(["description_duplicate", "description_length", "title_duplicate", "title_length"]);
  });

  it("treats robots.txt blocking everything as serious, and skips error pages", () => {
    expect(seoIssues({ pages: [page({ status: 404, title: null })], ...none, robots: "blocks_all" }).map((i) => [i.kind, i.severity])).toEqual([["robots_blocks_all", "high"]]);
  });
});

describe("seoChecks and the fix budget", () => {
  const report = (issues: ReturnType<typeof seoIssues>) => ({ pages: [{ url: "https://acme.example/", status: 200, title: "x" }], issues, robots: "ok" as const, sitemap: null, notCrawled: 0 });

  it("turns issues into one check per area, green when clean", () => {
    const cs = seoChecks(report(seoIssues({ pages: [page({ title: null, imagesMissingAlt: ["https://acme.example/a.jpg"] })], robots: "ok", sitemap: "x", broken: [] })));
    const by = Object.fromEntries(cs.map((c) => [c.id, c.status]));
    expect(by).toMatchObject({ web_seo_titles: "red", web_seo_images: "amber", web_seo_headings: "green", web_seo_links: "green" });
    expect(cs.find((c) => c.id === "web_seo_titles")?.finding).toMatchObject({ severity: "high", category: "SEO", timeline: "Now" });
    expect(cs.find((c) => c.id === "web_seo_headings")?.finding).toBeUndefined();
    expect(cs.find((c) => c.id === "web_seo_headings")?.detail).toBe("No problems found on 1 page checked.");
  });

  it("allows up to 10% of issues, at least one", () => {
    expect(fixBudget(0)).toBe(0);
    expect(fixBudget(3)).toBe(1);
    expect(fixBudget(25)).toBe(2);
    expect(fixBudget(40, 0.25)).toBe(10);
    expect(fixBudget(40, 0)).toBe(0);
  });

  it("offers only safe fixes, within the budget, home page first", () => {
    const imgs = Array.from({ length: 5 }, (_, i) => `https://acme.example/${i}.jpg`);
    const issues = seoIssues({ pages: [page({ imagesMissingAlt: imgs, h1Count: 0, lang: null, canonical: null, wordCount: 10 })], robots: "missing", sitemap: null, broken: [] });
    expect(issues).toHaveLength(11);
    const f = fixableIssues(report(issues));
    expect(f.map((i) => i.fix?.imageUrl)).toEqual([imgs[0]]);
  });
});

describe("altFromFileName", () => {
  it("turns readable file names into a starting point, and skips camera names", () => {
    const { altFromFileName } = SEO;
    expect(altFromFileName("https://a.example/wp-content/uploads/2026/05/team-photo-1024x683.jpg")).toBe("Team photo");
    expect(altFromFileName("https://a.example/Leeds_Office_Front-scaled.webp")).toBe("Leeds office front");
    expect(altFromFileName("https://a.example/IMG_1234.jpg")).toBe("");
    expect(altFromFileName("https://a.example/DSC0042.JPG")).toBe("");
    expect(altFromFileName("https://a.example/a8f3e2c1.png")).toBe("");
    expect(altFromFileName("https://a.example/2024-05-01.png")).toBe("");
  });
});
