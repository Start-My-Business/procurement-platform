import "server-only";
// SEO fixes through the owner's WordPress site: suggest, apply (only what the owner ticked and
// approved), undo. Only image alt text, only up to the staff-set share of the SEO issues found
// (docs/DECISIONS.md P3-19 to P3-23). In demo mode nothing is sent to any website: fixes are
// recorded as simulated and labelled that way.
import { env, isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import { altText } from "./ai";
import { decryptSecret, SecretError } from "./crypto";
import { fixableIssues, fixBudget } from "./domain";
import type { AuditRecord, BusinessAuditRepo, WebsiteFix } from "./repo";
import { analyseSeoPage } from "./seo";
import { guardedFetch } from "./website";
import { applyTargets, cleanAlt, findImage, planAltFix, sameImage, sameSite, undoTargets, WpError, type WpCreds, type WpTarget } from "./wordpress";

/** Connecting a real site needs the encryption key; demo mode simulates it. */
export const canConnectWebsites = () => isDemoMode || Boolean(env.connectorSecretKey);

/** What the owner can fix on this audit, and how much of the allowance is used. */
export async function fixPlan(repo: BusinessAuditRepo, a: AuditRecord) {
  const seo = a.websiteResult?.seo ?? null;
  const [share, fixes, connection] = await Promise.all([repo.fixShare(), repo.fixes(a.id), repo.websiteConnection()]);
  const total = seo?.issues.length ?? 0;
  const budget = fixBudget(total, share);
  const candidates = seo ? fixableIssues(seo, share) : [];
  const applied = fixes.filter((f) => f.status === "applied").length;
  const matches = Boolean(connection && a.website && sameSite(connection.siteUrl, a.website));
  return { seo, share, total, budget, candidates, fixes, applied, connection, matches };
}

async function creds(repo: BusinessAuditRepo): Promise<WpCreds> {
  const [c, box] = await Promise.all([repo.websiteConnection(), repo.connectionSecret()]);
  if (!c || !box) throw new ActionError("Connect your WordPress site first.");
  try {
    return { site: c.siteUrl, api: c.apiUrl, username: c.username, password: decryptSecret(box, env.connectorSecretKey) };
  } catch (e) {
    if (e instanceof SecretError) throw new ActionError("We can’t read the saved WordPress password. Disconnect and connect again.");
    throw e;
  }
}

/** Suggest alt text for each image within the allowance that doesn't have a suggestion yet. */
export async function suggestFixes(repo: BusinessAuditRepo, a: AuditRecord): Promise<number> {
  const p = await fixPlan(repo, a);
  if (!p.connection) throw new ActionError("Connect your WordPress site first.");
  if (!p.matches) throw new ActionError("The connected site isn’t the website in this audit.");
  const have = new Set(p.fixes.map((f) => f.imageUrl));
  const todo = p.candidates.filter((i) => i.fix && !have.has(i.fix.imageUrl)).slice(0, 25);
  const titles = new Map(p.seo?.pages.map((x) => [x.url, x.title]) ?? []);
  const out = [];
  for (let i = 0; i < todo.length; i += 5) {
    out.push(...(await Promise.all(todo.slice(i, i + 5).map(async (issue) => {
      const s = await altText(issue.fix!.imageUrl, issue.page ? (titles.get(issue.page) ?? null) : null);
      return { pageUrl: issue.page ?? a.website!, imageUrl: issue.fix!.imageUrl, suggested: s.text, suggestedBy: s.by };
    }))));
  }
  await repo.suggestFixes(a.id, out);
  return out.length;
}

/** Does the live page now give the image alt text? Null if we can't tell (caching, page down). */
async function liveCheck(pageUrl: string, imageUrl: string): Promise<boolean | null> {
  try {
    const page = await guardedFetch(pageUrl, { headers: { "Cache-Control": "no-cache" } });
    if (page.status >= 400) return null;
    const seo = analyseSeoPage(page.body, page.url.toString(), page.status);
    return !seo.imagesMissingAlt.some((u) => sameImage(u, imageUrl));
  } catch {
    return null;
  }
}

export type ApplyResult = { applied: number; failed: number };

/** Apply the fixes the owner ticked, with the text they approved. Each one all-or-nothing. */
export async function applyFixes(repo: BusinessAuditRepo, a: AuditRecord, approved: { id: string; text: string }[]): Promise<ApplyResult> {
  const p = await fixPlan(repo, a);
  if (!p.connection) throw new ActionError("Connect your WordPress site first.");
  if (!p.matches) throw new ActionError("The connected site isn’t the website in this audit.");
  const byId = new Map(p.fixes.map((f) => [f.id, f]));
  const chosen = approved.map((x) => ({ fix: byId.get(x.id), text: cleanAlt(x.text) }));
  if (chosen.some((c) => !c.fix || c.fix.status === "applied")) throw new ActionError("One of those fixes isn’t available any more. Reload the page.");
  if (chosen.some((c) => !c.text)) throw new ActionError("Every ticked image needs alt text. Type a short description, or untick it.");
  if (p.applied + chosen.length > p.budget) {
    throw new ActionError(`You can make up to ${p.budget} fix${p.budget === 1 ? "" : "es"} on this audit. Untick some.`);
  }
  const allowed = new Set(p.candidates.map((i) => i.fix?.imageUrl));
  if (chosen.some((c) => !allowed.has(c.fix!.imageUrl))) throw new ActionError("That image isn’t one of the fixes allowed on this audit.");

  const wp = isDemoMode ? null : await creds(repo);
  let applied = 0;
  let failed = 0;
  for (const { fix, text } of chosen as { fix: WebsiteFix; text: string }[]) {
    try {
      let targets: WpTarget[];
      if (!wp) {
        targets = [{ type: "media", id: 0, before: "", after: text }]; // simulated: nothing sent anywhere
      } else {
        targets = planAltFix(await findImage(wp, fix.imageUrl), text);
        if (!targets.length) {
          throw new WpError("We couldn’t find this image in WordPress’s media library or page content. It may come from your theme or a page builder, so it needs fixing by hand.");
        }
        await applyTargets(wp, targets);
      }
      const at = new Date().toISOString();
      await repo.updateFix(fix.id, { status: "applied", appliedText: text, targets, error: null, appliedAt: at, undoneAt: null, liveChecked: wp ? await liveCheck(fix.pageUrl, fix.imageUrl) : null });
      applied++;
    } catch (e) {
      const msg = e instanceof WpError || e instanceof ActionError ? e.message : "Something went wrong talking to WordPress. Nothing was changed.";
      if (!(e instanceof WpError || e instanceof ActionError)) console.error("apply fix failed", e);
      await repo.updateFix(fix.id, { status: "failed", appliedText: text, error: msg.slice(0, 500) });
      failed++;
    }
  }
  return { applied, failed };
}

/** Put back what a fix changed. Anything edited since in WordPress is left alone. */
export async function undoFix(repo: BusinessAuditRepo, a: AuditRecord, fixId: string): Promise<{ skipped: number }> {
  const fix = (await repo.fixes(a.id)).find((f) => f.id === fixId);
  if (!fix || fix.status !== "applied") throw new ActionError("That fix isn’t applied.");
  let skipped = 0;
  if (!fix.simulated) {
    try {
      ({ skipped } = await undoTargets(await creds(repo), fix.targets));
    } catch (e) {
      if (e instanceof WpError) throw new ActionError(e.message);
      throw e;
    }
  }
  await repo.updateFix(fix.id, {
    status: "undone",
    undoneAt: new Date().toISOString(),
    error: skipped ? `${skipped} change${skipped === 1 ? " was" : "s were"} left as they are, because ${skipped === 1 ? "it’s" : "they’ve"} been edited in WordPress since.` : null,
  });
  return { skipped };
}
