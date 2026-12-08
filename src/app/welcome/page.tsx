import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicShell } from "@/components/public-shell";
import { StageQuestion } from "@/components/stage-question";
import { Skeleton } from "@/components/ui";
import { FRONT_DOOR_QUESTION, STAGE_LABEL } from "@/lib/platform/domain";
import { getPlatformRepo } from "@/lib/platform/repo";
import { requireCustomer } from "@/lib/session";

export const metadata: Metadata = { title: "Welcome" };

// Signed-in customers who haven't answered the question come here; others can change their answer.
async function Question() {
  const session = await requireCustomer();
  const profile = await (await getPlatformRepo(session)).getCustomerProfile();
  return (
    <>
      <p className="mt-2 mb-6 text-muted">
        {profile?.stage
          ? `You told us: ${STAGE_LABEL[profile.stage].toLowerCase()}. Choose again to change it.`
          : `Welcome to Start My Business, ${session.orgName}. We'll take you to the right place to start.`}
      </p>
      <StageQuestion current={profile?.stage} />
    </>
  );
}

export default function WelcomePage() {
  return (
    <PublicShell width="wide">
      <h1 className="text-[28px] leading-tight font-extrabold tracking-tight">{FRONT_DOOR_QUESTION}</h1>
      <Suspense fallback={<Skeleton className="mt-6 h-28" />}>
        <Question />
      </Suspense>
    </PublicShell>
  );
}
