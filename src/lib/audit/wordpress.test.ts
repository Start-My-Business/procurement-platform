import { describe, expect, it } from "vitest";
import {
  applyTargets, cleanAlt, discoverApi, findImage, imageSearchTerm, normaliseSite, planAltFix, route, sameImage, tagsWithoutAlt,
  undoTargets, verifyWp, withAlt, type Http, type WpCreds,
} from "./wordpress";

const SITE = "https://acme.example";
const IMG = "https://acme.example/wp-content/uploads/2026/05/team-photo-1024x683.jpg";
const TAG = `<img src="${IMG}" class="wp-image-7" width="1024">`;

/** A small in-memory WordPress: one media item, one page using the image, and an editor login. */
function fakeWp(o: { caps?: Record<string, boolean>; linkHeader?: string; failPost?: string } = {}) {
  const media = { id: 7, source_url: "https://acme.example/wp-content/uploads/2026/05/team-photo.jpg", alt_text: "", media_details: { sizes: { large: { source_url: IMG } } } };
  const pages: Record<number, string> = { 12: `<!-- wp:html --><p>Meet us</p>${TAG}<p>${TAG}</p><!-- /wp:html -->`, 13: `<p>Other</p>` };
  const log: string[] = [];
  const http: Http = async (url, req) => {
    const u = new URL(url);
    const method = req.method ?? "GET";
    log.push(`${method} ${u.pathname}${u.search}`);
    const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body), headers: {} });
    if (u.pathname === "/" && !u.search) return { status: 200, body: "<html>", headers: { link: o.linkHeader ?? `<${SITE}/wp-json/>; rel="https://api.w.org/"` } };
    if (u.pathname === "/wp-json/") return ok({ namespaces: ["oembed/1.0", "wp/v2"] });
    if (req.headers?.Authorization !== "Basic " + Buffer.from("editor:abcdefghijkl").toString("base64")) return { status: 401, body: "{}", headers: {} };
    const path = u.pathname.replace("/wp-json/", "");
    if (path === "wp/v2/users/me") return ok({ id: 1, name: "Edie Editor", capabilities: o.caps ?? { upload_files: true, edit_others_posts: true, edit_pages: true } });
    if (path === "wp/v2/media" && method === "GET") return ok(u.searchParams.get("search") === "team-photo" ? [media] : []);
    if (path === "wp/v2/media/7") {
      if (method === "POST") {
        if (o.failPost === "media") return { status: 500, body: "{}", headers: {} };
        media.alt_text = JSON.parse(req.body!).alt_text;
      }
      return ok(media);
    }
    if (path === "wp/v2/pages" && method === "GET") return ok(Object.entries(pages).filter(([, raw]) => raw.includes(u.searchParams.get("search")!)).map(([id, raw]) => ({ id: Number(id), link: `${SITE}/p${id}`, content: { raw } })));
    if (path === "wp/v2/posts" && method === "GET") return ok([]);
    const m = path.match(/^wp\/v2\/pages\/(\d+)$/);
    if (m) {
      if (method === "POST") {
        if (o.failPost === "page") return { status: 500, body: "{}", headers: {} };
        pages[Number(m[1])] = JSON.parse(req.body!).content;
      }
      return ok({ id: Number(m[1]), link: "", content: { raw: pages[Number(m[1])] } });
    }
    return { status: 404, body: "{}", headers: {} };
  };
  return { http, media, pages, log };
}
const creds: WpCreds = { site: SITE, api: `${SITE}/wp-json/`, username: "editor", password: "abcd efgh ijkl" };

describe("addresses", () => {
  it("only accepts HTTPS site addresses", () => {
    expect(normaliseSite("Acme.example/")).toBe("https://acme.example");
    expect(normaliseSite("https://acme.example/blog/")).toBe("https://acme.example/blog");
    expect(() => normaliseSite("http://acme.example")).toThrow(/HTTPS/);
    expect(() => normaliseSite("https://user:pw@acme.example")).toThrow(/just the website/);
  });
  it("builds REST addresses for both kinds of API root", () => {
    expect(route("https://a.example/wp-json/", "wp/v2/media", { search: "a b" })).toBe("https://a.example/wp-json/wp/v2/media?search=a+b");
    expect(route("https://a.example/?rest_route=/", "wp/v2/media/7")).toBe("https://a.example/?rest_route=/wp/v2/media/7");
  });
  it("matches image addresses across http/https, www and size queries", () => {
    expect(sameImage("http://www.acme.example/a%20b.jpg?ver=2", "https://acme.example/a b.jpg")).toBe(true);
    expect(sameImage("https://acme.example/a.jpg", "https://cdn.example/a.jpg")).toBe(false);
    expect(imageSearchTerm(IMG)).toBe("team-photo");
    expect(imageSearchTerm("https://a.example/up/hero-scaled.jpeg")).toBe("hero");
  });
});

describe("tags and alt text", () => {
  it("finds only matching tags with no alt", () => {
    const html = `${TAG}<img src="${IMG}" alt=""><img src="/other.jpg">`;
    expect(tagsWithoutAlt(html, IMG, SITE + "/")).toEqual([TAG]);
    expect(tagsWithoutAlt(`<img src="/wp-content/uploads/2026/05/team-photo-1024x683.jpg">`, IMG, SITE + "/")).toHaveLength(1);
  });
  it("adds alt and changes nothing else, escaping quotes", () => {
    expect(withAlt(TAG, `Team "photo" & co`)).toBe(`<img alt="Team &quot;photo&quot; &amp; co" src="${IMG}" class="wp-image-7" width="1024">`);
    expect(() => withAlt(`<img alt="x" src="a">`, "y")).toThrow(/already/);
  });
  it("cleans alt text to one short line", () => {
    expect(cleanAlt("  The <b>team</b>\n outside ")).toBe("The team outside");
    expect(cleanAlt("x".repeat(200))).toHaveLength(125);
  });
});

describe("connecting", () => {
  it("finds the API from WordPress’s Link header, but never on another site", async () => {
    expect(await discoverApi(SITE, fakeWp().http)).toBe(`${SITE}/wp-json/`);
    expect(await discoverApi(SITE, fakeWp({ linkHeader: `<https://evil.example/wp-json/>; rel="https://api.w.org/"` }).http)).toBe(`${SITE}/wp-json/`);
  });
  it("checks the login and that it can edit pages and media", async () => {
    expect(await verifyWp(creds, fakeWp().http)).toBe("Edie Editor");
    await expect(verifyWp({ ...creds, password: "wrong" }, fakeWp().http)).rejects.toThrow(/didn’t accept/);
    await expect(verifyWp(creds, fakeWp({ caps: { upload_files: true } }).http)).rejects.toThrow(/Editor or Administrator/);
  });
});

describe("fixing alt text", () => {
  it("finds the media item and the page, and plans the smallest change", async () => {
    const wp = fakeWp();
    const found = await findImage(creds, IMG, wp.http);
    expect(found.media).toEqual({ id: 7, alt: "" });
    expect(found.content).toEqual([{ type: "pages", id: 12, tags: [TAG] }]);
    const plan = planAltFix(found, "Our team outside the shop");
    expect(plan).toEqual([
      { type: "media", id: 7, before: "", after: "Our team outside the shop" },
      { type: "pages", id: 12, before: TAG, after: withAlt(TAG, "Our team outside the shop") },
    ]);
  });

  it("applies, then undoes back to exactly what was there", async () => {
    const wp = fakeWp();
    const original = wp.pages[12];
    const plan = planAltFix(await findImage(creds, IMG, wp.http), "Our team");
    await applyTargets(creds, plan, wp.http);
    expect(wp.media.alt_text).toBe("Our team");
    expect(wp.pages[12]).toBe(original.split(TAG).join(withAlt(TAG, "Our team")));
    expect(wp.pages[12]).toContain("<!-- wp:html -->"); // the rest of the page is untouched
    expect(await undoTargets(creds, plan, wp.http)).toEqual({ undone: 2, skipped: 0 });
    expect(wp.media.alt_text).toBe("");
    expect(wp.pages[12]).toBe(original);
  });

  it("puts things back if any change fails", async () => {
    const wp = fakeWp({ failPost: "page" });
    const plan = planAltFix(await findImage(creds, IMG, wp.http), "Our team");
    await expect(applyTargets(creds, plan, wp.http)).rejects.toThrow(/error \(500\)/);
    expect(wp.media.alt_text).toBe("");
  });

  it("won’t overwrite a change someone made in WordPress since", async () => {
    const wp = fakeWp();
    const plan = planAltFix(await findImage(creds, IMG, wp.http), "Our team");
    wp.media.alt_text = "Typed by the owner";
    await expect(applyTargets(creds, plan, wp.http)).rejects.toThrow(/changed in WordPress/);
    expect(wp.media.alt_text).toBe("Typed by the owner");

    const wp2 = fakeWp();
    const plan2 = planAltFix(await findImage(creds, IMG, wp2.http), "Our team");
    await applyTargets(creds, plan2, wp2.http);
    wp2.media.alt_text = "Edited later";
    expect(await undoTargets(creds, plan2, wp2.http)).toEqual({ undone: 1, skipped: 1 });
    expect(wp2.media.alt_text).toBe("Edited later");
  });

  it("plans nothing when WordPress doesn’t hold the image (theme or page builder)", async () => {
    const found = await findImage(creds, "https://acme.example/wp-content/themes/x/logo.png", fakeWp().http);
    expect(planAltFix(found, "Logo")).toEqual([]);
  });
});

describe("one-click connection", () => {
  const index = (authorization?: string) => {
    const base = fakeWp().http;
    const http: Http = async (url, req) =>
      new URL(url).pathname === "/wp-json/"
        ? { status: 200, body: JSON.stringify({ namespaces: ["wp/v2"], authentication: authorization ? { "application-passwords": { endpoints: { authorization } } } : [] }), headers: {} }
        : base(url, req);
    return http;
  };
  it("finds WordPress's approval screen on the same site only", async () => {
    const { authorizeEndpoint } = await import("./wordpress");
    expect(await authorizeEndpoint(SITE, index(`${SITE}/wp-admin/authorize-application.php`))).toEqual({ api: `${SITE}/wp-json/`, authorize: `${SITE}/wp-admin/authorize-application.php` });
    expect((await authorizeEndpoint(SITE, index("https://evil.example/wp-admin/authorize-application.php"))).authorize).toBeNull();
    expect((await authorizeEndpoint(SITE, index())).authorize).toBeNull(); // application passwords turned off
  });
  it("builds the approval link with where to come back to", async () => {
    const { authorizeLink } = await import("./wordpress");
    const u = new URL(authorizeLink(`${SITE}/wp-admin/authorize-application.php`, { appName: "Start My Business", appId: "id-1", successUrl: "https://smb.example/cb?state=abc", rejectUrl: "https://smb.example/cb?state=abc&rejected=1" }));
    expect(u.searchParams.get("app_name")).toBe("Start My Business");
    expect(u.searchParams.get("success_url")).toBe("https://smb.example/cb?state=abc");
    expect(u.searchParams.get("reject_url")).toBe("https://smb.example/cb?state=abc&rejected=1");
  });
});
