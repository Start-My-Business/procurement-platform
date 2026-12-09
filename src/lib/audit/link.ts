import "server-only";
import type { Session } from "@/lib/session";
import { getAuditRepo } from "./repo";

/**
 * After a request is raised from a health audit finding, link the two so the finding shows as
 * in progress (and done when the job is signed off). Never fails the request itself.
 */
export async function linkFindingQuietly(session: Session, findingId: string | null | undefined, requestId: string) {
  if (!findingId) return;
  try {
    await (await getAuditRepo({ kind: "business", session })).linkRequest(findingId, requestId);
  } catch (e) {
    console.error("couldn't link finding to request", e);
  }
}
