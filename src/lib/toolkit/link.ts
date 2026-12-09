import "server-only";
import type { Session } from "@/lib/session";
import { serviceOf, stageById, type StageService } from "./domain";
import { getJourneyRepo } from "./repo";

/** "formation.formation" → the stage and service a request was raised from, if real. */
export function parseRoadmapRef(ref: unknown): { stageId: string; serviceKey: string; service: StageService; stageLabel: string } | null {
  if (typeof ref !== "string" || ref.length > 60) return null;
  const [stageId, serviceKey] = ref.split(".");
  const service = stageId && serviceKey ? serviceOf(stageId, serviceKey) : undefined;
  return service ? { stageId, serviceKey, service, stageLabel: stageById(stageId)!.label } : null;
}

/**
 * After a request is raised from a roadmap stage, link the two so the stage shows the job, and
 * ticks its checks once the job is signed off. Never fails the request itself.
 */
export async function linkRoadmapQuietly(session: Session, ref: string | null | undefined, requestId: string) {
  const r = parseRoadmapRef(ref);
  if (!r) return;
  try {
    await (await getJourneyRepo(session)).link(requestId, r.stageId, r.serviceKey);
  } catch (e) {
    console.error("couldn't link request to roadmap", e);
  }
}
