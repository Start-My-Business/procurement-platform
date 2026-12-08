import "server-only";
import { cookies } from "next/headers";
import { parseStage, type BusinessStage } from "./domain";

// A visitor who answers before signing up: the answer waits in this cookie until their
// business exists, then /home saves it (see src/app/home/route.ts).
const PENDING_STAGE_COOKIE = "smb_start";

export async function holdStage(stage: BusinessStage) {
  (await cookies()).set(PENDING_STAGE_COOKIE, stage, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24,
  });
}

export async function takeHeldStage(): Promise<BusinessStage | null> {
  const store = await cookies();
  const stage = parseStage(store.get(PENDING_STAGE_COOKIE)?.value);
  if (stage) store.delete(PENDING_STAGE_COOKIE);
  return stage;
}

export async function peekHeldStage(): Promise<BusinessStage | null> {
  return parseStage((await cookies()).get(PENDING_STAGE_COOKIE)?.value);
}
