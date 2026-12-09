import "server-only";
import type { Session } from "@/lib/session";
import { getAuditRepo } from "./repo";
import { forgetVisitorKey, visitorKey } from "./visitor";

/**
 * After sign-up (or sign-in), move an audit run while signed out into this business. Only call
 * where cookies can be changed (a Server Action or Route Handler). True if one was moved.
 */
export async function claimVisitorAudit(session: Session): Promise<boolean> {
  if (session.orgType !== "customer") return false;
  const key = await visitorKey();
  if (!key) return false;
  try {
    const moved = await (await getAuditRepo({ kind: "business", session })).claim(key);
    await forgetVisitorKey();
    return moved > 0;
  } catch (e) {
    console.error("couldn't claim the visitor's audit", e);
    return false;
  }
}
