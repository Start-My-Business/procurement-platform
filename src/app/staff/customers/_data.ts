import "server-only";
import { customerStatus, isAtRisk, monitorCustomer } from "@/lib/compliance/domain";
import { getPlatformRepo } from "@/lib/platform/repo";
import { today } from "@/lib/procurement/domain";
import { getStaffProcurementRepo } from "@/lib/procurement/repo";
import { requireStaff } from "@/lib/session";

/** Every customer business with its spend, satisfaction and activity (prototype Customers tab). */
export async function loadCustomerMonitoring() {
  const session = await requireStaff();
  const [orgs, jobs] = await Promise.all([
    getPlatformRepo(session).then((r) => r.listOrganisations()),
    getStaffProcurementRepo(session).then((r) => r.listMonitorJobs()),
  ]);
  const now = today();
  return orgs
    .filter((o) => o.type === "customer")
    .map((o) => {
      const m = monitorCustomer(o.createdAt, jobs.filter((j) => j.orgId === o.id));
      return { org: o, m, status: customerStatus(m, now), atRisk: isAtRisk(m, now) };
    });
}
