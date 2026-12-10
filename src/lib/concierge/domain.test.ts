import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/lib/procurement/domain";
import {
  CATALOGUE,
  CONNECTIONS_HREF,
  EST_GOALS,
  FOLLOW_UPS,
  NEW_GOALS,
  addCountryTasks,
  addTasks,
  fits,
  goalFromText,
  growthUpside,
  nameToCheck,
  pickFromText,
  planCounts,
  replay,
  serviceFor,
  templateReport,
  viewTasks,
  type GoalId,
  type Task,
  type Turn,
} from "./domain";

const t = (q: string, v: string, label = v): Turn => ({ q, v, label });
const start = (stage: "new" | "est", name = "Bloom & Co", site = "none") => [t("stage", stage), t("name", name), t("site", site, site === "none" ? "Not yet" : site)];
const texts = (r: ReturnType<typeof replay>) => r.messages.flatMap((m) => (m.kind === "bot" ? [m.text] : []));

/** Answers every follow-up for a goal with its first option (or "x" for text). */
function walkGoal(turns: Turn[], goal: GoalId): Turn[] {
  turns = [...turns, t("goal", goal)];
  for (let guard = 0; guard < 10; guard++) {
    const r = replay(turns);
    const q = r.question!;
    if (q.id === "goal" || q.id === "supplier") return turns;
    turns = [...turns, t(q.id, q.options?.[0]?.value ?? "x")];
  }
  throw new Error("goal never finished");
}

describe("the conversation", () => {
  it("greets and asks where they are, one question at a time", () => {
    const r = replay([]);
    expect(texts(r)[0]).toMatch(/^Hi, I'm your Start My Business concierge/);
    expect(r.question?.id).toBe("stage");
    expect(r.question?.options?.map((o) => o.label)).toEqual(["I'm starting a business", "My business is already up and running"]);
  });

  it("asks a new business for its idea and website, then offers the four startup goals", () => {
    const r = replay(start("new"));
    expect(texts(r)).toContain("Exciting. What's your business idea, or the name you have in mind?");
    expect(texts(r)).toContain("Do you have a website or social page yet?");
    expect(r.question?.id).toBe("goal");
    expect(r.question?.options?.map((o) => o.value)).toEqual(NEW_GOALS.map((g) => g.id));
    expect(texts(r).at(-1)).toBe("What would you most like to achieve? Pick one to start; we can do the others after.");
  });

  it("asks an established business for its company and website, then offers the six goals", () => {
    const r = replay(start("est", "Northside Florist Ltd", "northsideflorist.co.uk"));
    expect(texts(r)).toContain("Thanks. And what's the website for Northside Florist Ltd?");
    expect(r.question?.options?.map((o) => o.value)).toEqual(EST_GOALS.map((g) => g.id));
    expect(r.answers.site).toBe("northsideflorist.co.uk");
  });

  it.each([...NEW_GOALS.map((g) => ["new", g.id]), ...EST_GOALS.map((g) => ["est", g.id])] as ["new" | "est", GoalId][])(
    "reaches a report for %s / %s and then offers the other goals",
    (stage, goal) => {
      const turns = walkGoal(start(stage, "Florist Ltd"), goal);
      const r = replay(turns);
      expect(r.reports).toEqual([{ key: String(turns.length - 1), goal, goalText: null }]);
      expect(r.messages.some((m) => m.kind === "report" && m.goal === goal)).toBe(true);
      expect(r.done).toEqual([goal]);
      expect(r.question?.afterReport).toBe(true);
      expect(r.question?.options?.map((o) => o.value)).not.toContain(goal);
      expect(texts(r).at(-1)).toBe("What would you like to look at next?");
    }
  );

  it("asks every follow-up for growing, in order", () => {
    const turns = walkGoal(start("est", "Florist Ltd", "florist.co.uk"), "grow");
    expect(turns.slice(4).map((x) => x.q)).toEqual(["f:grow:0", "f:grow:1", "f:grow:2"]);
    expect(FOLLOW_UPS.grow).toHaveLength(3);
  });

  it("profit, all handled: never asks to connect Xero or QuickBooks", () => {
    let turns = [...start("est", "Florist Ltd"), t("goal", "profit"), t("f:profit:0", "handled", "Yes, it's all handled")];
    let r = replay(turns);
    expect(r.question?.id).toBe("profit:cost");
    expect(texts(r).at(-1)).toBe("Good to hear. I won't ask for your accounts.\nWhat's your biggest cost at the moment?");
    turns = [...turns, t("profit:cost", "Rent")];
    r = replay(turns);
    expect(r.reports.map((x) => x.goal)).toEqual(["profit"]);
    expect(texts(r).join(" ")).not.toMatch(/Xero|QuickBooks/);
    expect(r.messages.some((m) => m.kind === "link")).toBe(false);
  });

  it("profit, would like help: offers to connect, and links to the connections page", () => {
    const base = [...start("est", "Florist Ltd"), t("goal", "profit"), t("f:profit:0", "help")];
    const r = replay(base);
    expect(r.question?.id).toBe("profit:conn");
    expect(r.question?.options?.map((o) => o.label)).toEqual(["Connect Xero", "Connect QuickBooks", "Not now"]);
    const xero = replay([...base, t("profit:conn", "xero", "Connect Xero")]);
    expect(xero.messages).toContainEqual({ kind: "link", href: CONNECTIONS_HREF, label: "Connect Xero" });
    expect(xero.reports).toHaveLength(1);
    const later = replay([...base, t("profit:conn", "later", "Not now")]);
    expect(later.messages.some((m) => m.kind === "link")).toBe(false);
    expect(later.reports).toHaveLength(1);
    // Only the three choices: free text doesn't fit an options-only question.
    expect(replay([...base, t("profit:conn", "maybe")]).question?.id).toBe("profit:conn");
  });

  it("expand: says whether SMB forms companies in the country", () => {
    const base = [...start("est", "Florist Ltd"), t("goal", "expand")];
    expect(texts(replay([...base, t("f:expand:0", "Belgium")]))).toContain("Good news: we can set up a company in Belgium for you, and handle the trademark and local accounts too.");
    expect(texts(replay([...base, t("f:expand:0", "Narnia")]))).toContain("That's not one of the countries we form companies in yet, but I can still help you plan the move.");
  });

  it("takes a goal in their own words as 'other' and reports on it", () => {
    const r = replay([...start("new"), t("goal", "other", "Find a co-founder")]);
    expect(r.reports).toEqual([{ key: "3", goal: "other", goalText: "Find a co-founder" }]);
    expect(r.question?.id).toBe("goal");
  });

  it("asks a business that looks like a supplier, once, and links to the panel", () => {
    const turns = walkGoal(start("est", "Northside Accountants Ltd", "northside.co.uk"), "risk");
    let r = replay(turns);
    expect(r.question?.id).toBe("supplier");
    r = replay([...turns, t("supplier", "yes", "Yes, I'd like to work with SMB clients")]);
    expect(r.messages).toContainEqual({ kind: "link", href: "/join/supplier?name=Northside+Accountants+Ltd", label: "Apply to join the panel" });
    expect(r.question?.id).toBe("goal");
    // Not asked again after the next report.
    const more = walkGoal([...turns, t("supplier", "no")], "team");
    expect(replay(more).question?.id).toBe("goal");
  });

  it("doesn't ask the supplier question when nothing suggests it, or to a new business", () => {
    expect(replay(walkGoal(start("est", "Northside Florist Ltd"), "risk")).question?.id).toBe("goal");
    expect(replay(walkGoal(start("new", "Bloom Agency"), "idea")).question?.id).toBe("goal");
  });

  it("stops at an answer that doesn't fit the question (stale or tampered forms)", () => {
    const r = replay([t("stage", "new"), t("goal", "grow")]);
    expect(r.question?.id).toBe("name");
    expect(r.messages.filter((m) => m.kind === "me")).toHaveLength(1);
    expect(replay([t("stage", "maybe")]).question?.id).toBe("stage");
    // A goal already reported on can't be chosen again.
    const turns = walkGoal(start("est"), "grow");
    expect(replay([...turns, t("goal", "grow")]).reports).toHaveLength(1);
  });

  it("covers every goal, and then says so", () => {
    let turns = start("new");
    for (const g of NEW_GOALS) turns = walkGoal(turns, g.id);
    const r = replay(turns);
    expect(r.done).toEqual(NEW_GOALS.map((g) => g.id));
    expect(r.question?.options).toEqual([]);
    expect(texts(r).at(-1)).toMatch(/^That's every goal covered/);
  });
});

describe("typed answers", () => {
  it("matches typed words to options", () => {
    const stage = replay([]).question!;
    expect(pickFromText(stage, "just an idea for now")?.value).toBe("new");
    expect(pickFromText(stage, "we've traded for years")?.value).toBe("est");
    const q = replay([...start("est"), t("goal", "grow")]).question!;
    expect(pickFromText(q, "google search")?.value).toBe("google");
    expect(pickFromText(q, "a magazine")).toBeNull();
    expect(fits(q, "a magazine")).toBe(true); // follow-ups take their own words too
  });

  it("finds a goal from keywords, only among those on offer", () => {
    expect(goalFromText("I want to hire a bookkeeper", ["grow", "team"])).toBe("team");
    expect(goalFromText("We need better cash flow", ["grow", "profit"])).toBe("profit");
    expect(goalFromText("We need better cash flow", ["grow"])).toBeNull();
    expect(goalFromText("Raise money", ["idea", "raise"])).toBe("raise");
  });

  it("pulls a name to check from an idea", () => {
    expect(nameToCheck("Bloom & Co, a plant subscription box")).toBe("Bloom & Co");
    expect(nameToCheck("Kestrel Coffee")).toBe("Kestrel Coffee");
    expect(nameToCheck("a subscription box of locally roasted coffee for offices in Leeds")).toBeNull();
    expect(nameToCheck(undefined)).toBeNull();
  });
});

describe("reports without Claude", () => {
  it.each([...[...NEW_GOALS, ...EST_GOALS].map((g): GoalId => g.id), "other" as GoalId])("has a full first look for %s", (goal) => {
    const r = templateReport(goal);
    expect(r.headline).toBeTruthy();
    expect(r.findings.length).toBeGreaterThanOrEqual(2);
    expect(r.quickFixes.length).toBeGreaterThanOrEqual(1);
    expect(r.tasks.length).toBeGreaterThanOrEqual(1);
    expect(r.competitors).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/£\d/);
  });

  it("adds the matching offers, free tools first", () => {
    const r = templateReport("idea");
    const extra = r.tasks.filter((x) => x.ref);
    expect(extra).toHaveLength(3);
    expect(extra.every((x) => CATALOGUE.find((c) => c.id === x.ref)?.free)).toBe(true);
  });
});

describe("the plan", () => {
  let n = 0;
  const id = () => `task${++n}xx`;
  const now = "2026-12-10T10:00:00.000Z";

  it("adds tasks once, by title", () => {
    const a = addTasks([], [{ category: "Marketing", title: "Logo", quickWin: true }], "launch", id, now);
    const b = addTasks(a.tasks, [{ category: "Marketing", title: "logo", quickWin: false }, { category: "Finance", title: "VAT", quickWin: false, ref: "nope" }], "launch", id, now);
    expect(b.added).toBe(1);
    expect(b.tasks.map((x) => x.title)).toEqual(["Logo", "VAT"]);
    expect(b.tasks[1].ref).toBeNull();
  });

  it("adds a country's formation, trademark and accounts tasks, replacing the generic ones", () => {
    const base = addTasks([], templateReport("expand").tasks, "expand", id, now).tasks;
    const de = addCountryTasks(base, "Germany", id, now);
    const titles = de.tasks.map((x) => x.title);
    expect(titles).toEqual(expect.arrayContaining(["Germany company formation", "European Union trademark", "Bookkeeping and accounts in Germany"]));
    expect(titles).not.toContain("Local company formation");
    expect(titles).not.toContain("EU trademark");
    expect(de.tasks.find((x) => x.title === "Germany company formation")?.href).toBe("/services/company-formation/germany");
    expect(addCountryTasks(base, "Narnia", id, now).added).toBe(0);
  });

  it("filters: open tasks, quick wins, starred, completed and by category", () => {
    const mk = (title: string, p: Partial<Task>): Task => ({ id: id(), category: "Marketing", title, quick: false, done: false, star: false, goal: "grow", ref: null, href: null, requestId: null, createdAt: now, ...p });
    const tasks = [mk("a", {}), mk("b", { quick: true }), mk("c", { star: true, category: "Finance" }), mk("d", { done: true })];
    expect(viewTasks(tasks, "all").map((x) => x.title)).toEqual(["c", "b", "a"]);
    expect(viewTasks(tasks, "quick").map((x) => x.title)).toEqual(["b"]);
    expect(viewTasks(tasks, "star").map((x) => x.title)).toEqual(["c"]);
    expect(viewTasks(tasks, "done").map((x) => x.title)).toEqual(["d"]);
    expect(viewTasks(tasks, "Finance").map((x) => x.title)).toEqual(["c"]);
    expect(planCounts(tasks)).toMatchObject({ all: 3, quick: 1, star: 1, done: 1, byCategory: { Marketing: 2, Finance: 1 } });
  });

  it("knows which service 'Let's fix this' asks for", () => {
    expect(serviceFor({ ref: "t-seo", title: "Run a free SEO audit" })).toBeNull();
    expect(serviceFor({ ref: "s-tm", title: "Protect your name with a trademark" })).toBe("Trade mark");
    expect(serviceFor({ ref: null, title: "Belgium company formation" })).toBe("Company formation");
    expect(serviceFor({ ref: null, title: "Employment contracts" })).toBe("HR & payroll");
    expect(serviceFor({ ref: null, title: "Write down your top 3 goals" })).toBe("Something else");
    for (const c of CATALOGUE) if (c.service) expect(CATEGORIES).toContain(c.service);
    for (const g of [...NEW_GOALS, ...EST_GOALS]) for (const x of templateReport(g.id).tasks) {
      const s = serviceFor({ ref: x.ref ?? null, title: x.title });
      if (s) expect(CATEGORIES).toContain(s);
    }
  });
});

describe("the upside range for growing", () => {
  const answers = { stage: "est" as const, f: { grow_1: "100-1k", grow_2: "500-2k" } };
  const f = (severity: "high" | "medium" | "low", p: Partial<{ pillar: string; status: string; sample: boolean }> = {}) => ({ title: "x", detail: "", pillar: "digital", severity, status: "open", ...p });

  it("works it out from their answers and the website issues the audit found, with the working", () => {
    const u = growthUpside(answers, [f("high")])!;
    // 1,000 visitors × 12 × 2% × £300 × 5% to 12%
    expect(u).toMatchObject({ low: 3600, high: 8650 });
    expect(u.basis).toBe("Around 1,000 visitors a month, 2% becoming customers, a typical sale of about £300, and 5% to 12% more customers from fixing the 1 website issue your audit found.");
  });

  it("caps the lift, and ignores sample, closed and non-website findings", () => {
    const many = growthUpside(answers, Array.from({ length: 10 }, () => f("high")))!;
    expect(many.basis).toMatch(/30% to 50%/);
    expect(growthUpside(answers, [f("high", { sample: true }), f("high", { status: "done" }), f("high", { pillar: "compliance" })])).toBeNull();
  });

  it("gives no figure without their answers or any findings", () => {
    expect(growthUpside({ stage: "est", f: { grow_1: "100-1k", grow_2: "unsure" } }, [f("high")])).toBeNull();
    expect(growthUpside(answers, [])).toBeNull();
  });
});
