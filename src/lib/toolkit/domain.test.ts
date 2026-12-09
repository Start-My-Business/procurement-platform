import { describe, expect, it } from "vitest";
import {
  STAGES,
  allCategoriesKnown,
  checksFromJobs,
  choose,
  cleanChecks,
  currentStage,
  effectiveChecks,
  exitReady,
  fallbackAdvice,
  isValidChoice,
  journeySummary,
  neighbours,
  obligationsFor,
  stageById,
  stageStatus,
  startStage,
  visibleStages,
  type RoadmapLink,
} from "./domain";

const ids = (c: Parameters<typeof visibleStages>[0]) => visibleStages(c).map((s) => s.id);
const formation = stageById("formation")!;

describe("stages", () => {
  it("has 13 stages in five phases, in order", () => {
    expect(STAGES).toHaveLength(13);
    expect(new Set(STAGES.map((s) => s.phase))).toEqual(new Set([0, 1, 2, 3, 4]));
    expect(STAGES.map((s) => s.phase)).toEqual([...STAGES.map((s) => s.phase)].sort());
  });
  it("uses only real procurement categories", () => {
    expect(allCategoriesKnown()).toBe(true);
  });
  it("gives every stage an impact tag", () => {
    expect(STAGES.every((s) => s.impact.length > 0)).toBe(true);
  });
});

describe("structure decision", () => {
  it("shows everything but Where to Register and Formation until a structure is chosen", () => {
    expect(ids({})).not.toContain("jurisdiction");
    expect(ids({})).toContain("formation");
  });
  it("lets a limited company or LLP choose where to register", () => {
    expect(ids({ structure: "limited" })).toContain("jurisdiction");
    expect(ids({ structure: "llp" })).toContain("jurisdiction");
    expect(ids({ structure: "limited" })).toHaveLength(13);
  });
  it("keeps Formation for a partnership, without Where to Register", () => {
    const p = ids({ structure: "partnership" });
    expect(p).toContain("formation");
    expect(p).toContain("tax");
    expect(p).not.toContain("jurisdiction");
  });
  it("skips the whole Formation phase for a sole trader", () => {
    const s = ids({ structure: "sole" });
    expect(s).not.toContain("jurisdiction");
    expect(s).not.toContain("formation");
    expect(s).not.toContain("tax");
    expect(s[s.indexOf("structure") + 1]).toBe("brand");
  });
  it("clears the jurisdiction when the structure stops being a company", () => {
    expect(choose({ structure: "limited", jurisdiction: "uk" }, "structure", "sole")).toEqual({ structure: "sole", jurisdiction: null });
    expect(choose({ structure: "limited", jurisdiction: "uk" }, "structure", "llp").jurisdiction).toBe("uk");
  });
  it("only accepts the options on offer", () => {
    expect(isValidChoice("structure", "limited")).toBe(true);
    expect(isValidChoice("jurisdiction", "usa")).toBe(true);
    expect(isValidChoice("structure", "uk")).toBe(false);
    expect(isValidChoice("structure", "plc")).toBe(false);
  });
});

describe("navigation", () => {
  it("starts onboarding where the founder is", () => {
    expect(startStage("idea")).toBe("idea");
    expect(startStage("validated")).toBe("validate");
    expect(startStage("registered")).toBe("brand");
    expect(startStage("trading")).toBe("gtm");
  });
  it("falls back to the saved stage when the asked-for one is hidden", () => {
    expect(currentStage({ structure: "sole" }, "formation", "brand").id).toBe("brand");
    expect(currentStage({ structure: "limited" }, "formation", "brand").id).toBe("formation");
    expect(currentStage({}, null, "nope").id).toBe("structure");
  });
  it("counts and steps through visible stages only", () => {
    const n = neighbours({ structure: "sole" }, "structure");
    expect(n.next?.id).toBe("brand");
    expect(n.total).toBe(10);
    expect(neighbours({}, "idea").prev).toBeNull();
    expect(neighbours({}, "scale").next).toBeNull();
  });
});

describe("progress", () => {
  const link = (status: RoadmapLink["status"]): RoadmapLink => ({ stageId: "formation", serviceKey: "formation", requestId: "r1", title: "Company formation", status });

  it("ticks formation checks once the job is signed off, not before", () => {
    expect(effectiveChecks(formation, {}, [link("underway")])).toEqual([]);
    expect(effectiveChecks(formation, {}, [link("completed")])).toEqual([0, 1, 3]);
    expect(checksFromJobs(formation, { formation: { checks: [0], done: false } }, [link("completed")])).toEqual([1, 3]);
  });
  it("marks a stage in progress while a linked job is live", () => {
    expect(stageStatus(formation, {}, [])).toBe("not_started");
    expect(stageStatus(formation, {}, [link("quotes")])).toBe("in_progress");
    expect(stageStatus(formation, {}, [link("cancelled")])).toBe("not_started");
    expect(stageStatus(formation, {}, [link("completed")])).toBe("in_progress");
  });
  it("is done when every check is ticked or the founder marks it complete", () => {
    expect(stageStatus(formation, { formation: { checks: [2, 4], done: false } }, [link("completed")])).toBe("done");
    expect(stageStatus(formation, { formation: { checks: [], done: true } }, [])).toBe("done");
  });
  it("needs the decision as well as the checks for a decision stage", () => {
    const st = stageById("structure")!;
    expect(stageStatus(st, { structure: { checks: [0, 1], done: false } }, [], {})).toBe("in_progress");
    expect(stageStatus(st, { structure: { checks: [0, 1], done: false } }, [], { structure: "sole" })).toBe("done");
    expect(stageStatus(st, {}, [], { structure: "sole" })).toBe("in_progress");
  });
  it("is exit-ready only when every visible stage is done", () => {
    const c = { structure: "sole" as const };
    const all = Object.fromEntries(visibleStages(c).map((s) => [s.id, { checks: [], done: true }]));
    expect(exitReady(c, all, [])).toBe(true);
    expect(exitReady({ structure: "limited" }, all, [])).toBe(false);
    expect(journeySummary(c, all, []).done).toBe(10);
  });
  it("drops checks that don't exist", () => {
    expect(cleanChecks(formation, [4, 1, 1, 9, -1, 2.5])).toEqual([1, 4]);
  });
});

describe("obligations", () => {
  it("shows a sole trader only the obligations for everyone", () => {
    expect(obligationsFor({ employees: "no", vat: "no" }, { structure: "sole" }).map((o) => o.id)).toEqual(["bookkeeping", "selfassess"]);
  });
  it("adds payroll, VAT and company filings when they apply", () => {
    const o = obligationsFor({ employees: "yes", vat: "yes" }, { structure: "limited" }).map((x) => x.id);
    expect(o).toEqual(expect.arrayContaining(["payroll", "p60", "vat", "accounts", "ct600", "confirmation", "rd"]));
    expect(o).toHaveLength(9);
  });
  it("counts hiring soon as not yet an employer", () => {
    expect(obligationsFor({ employees: "soon", vat: "no" }, { structure: "partnership" }).map((x) => x.id)).not.toContain("payroll");
  });
});

describe("advice without Claude", () => {
  it("lists the open checks as steps", () => {
    const a = fallbackAdvice(formation, [0, 1]);
    expect(a.map((x) => x.detail)).toEqual(["Bank account open", "Share certificates issued", "Registered office confirmed"]);
    expect(fallbackAdvice(formation, [0, 1, 2, 3, 4])).toHaveLength(4);
  });
});
