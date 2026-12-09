import { describe, expect, it } from "vitest";
import { analyseHtml, checkWebsite, isPrivateIp, normaliseWebsite } from "./website";

describe("address guard", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fd00::1", "fc00::abcd", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "ff02::1", "not-an-ip",
  ])("blocks %s", (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2a00:1450:4009:81f::200e", "::ffff:8.8.8.8"])("allows %s", (ip) => expect(isPrivateIp(ip)).toBe(false));

  it("adds https and refuses anything that isn't a public web address", () => {
    expect(normaliseWebsite("acme.co.uk").toString()).toBe("https://acme.co.uk/");
    for (const bad of ["localhost", "http://localhost:3000", "file:///etc/passwd", "ftp://acme.co.uk", "http://127.0.0.1", "http://[::1]/", "http://169.254.169.254/latest", "https://user:pw@acme.co.uk", "https://acme.co.uk:8080", "intranet", "printer.local"])
      expect(() => normaliseWebsite(bad), bad).toThrow();
  });
  it("refuses a private address without fetching anything", async () => {
    const r = await checkWebsite("http://127.0.0.1", null);
    expect(r).toMatchObject({ error: "That address isn’t a public website.", html: null, dns: null });
  });
});

describe("reading a page", () => {
  const page = `<!doctype html><html><head><title>Acme &amp; Co | Widgets</title>
    <meta name="viewport" content="width=device-width"><meta name="description" content="We make the best widgets in Leeds.">
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script><script>gtag('config','G-1')</script>
    <script type="application/ld+json">{"@type":"Organization"}</script></head>
    <body><form><input type="email" name="e"><button>Send</button></form>
    <footer>Acme Widgets Ltd. Registered in England and Wales. Company number 01234567. Registered office: 1 High St.
    <a href="/privacy-policy">Privacy</a></footer><script src="https://assets.calendly.com/assets/external/widget.js"></script></body></html>`;
  it("finds what's there", () => {
    expect(analyseHtml(page, "01234567")).toEqual({
      title: "Acme & Co | Widgets", metaDescription: true, viewport: true, structuredData: true, privacyLink: true, cookieBanner: null,
      trackers: ["Google Analytics"], companyNumberShown: true, registeredOfficeShown: true, form: true, chatOrBooking: "Calendly",
    });
  });
  it("notices what's missing", () => {
    const f = analyseHtml("<html><body><p>Welcome</p><form><input name=q></form></body></html>", "01234567");
    expect(f).toMatchObject({ title: null, metaDescription: false, viewport: false, privacyLink: false, companyNumberShown: false, form: false, trackers: [] });
  });
  it("recognises a consent tool", () => {
    expect(analyseHtml('<script src="https://consent.cookiebot.com/uc.js"></script>', null).cookieBanner).toBe("Cookiebot");
    expect(analyseHtml('<div class="cookie-consent-banner">We use cookies</div>', null).cookieBanner).toBe("banner");
  });
  it("finds the company number even without the words", () => {
    expect(analyseHtml("<footer>Acme Ltd 1234567</footer>", "01234567").companyNumberShown).toBe(true);
  });
});
