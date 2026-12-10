import "server-only";
import { isDemoMode } from "@/lib/env";
import { ActionError } from "@/lib/procurement/errors";
import type { Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { Figure, FigureKind, Snapshot, Tone } from "./domain";

// ---------------------------------------------------------------------------
// The dashboard's stored figures (metric snapshots). Supabase, or server memory in demo mode.
// Row-level security in supabase/migrations/20261215000000_customer_dashboard.sql: members and
// staff read them; they're written only through save_metric_snapshots.
// ---------------------------------------------------------------------------

export interface SnapshotRepo {
  load(): Promise<Snapshot | null>;
  /** Replaces the business's whole set of figures. */
  save(s: Snapshot): Promise<void>;
}

export async function getSnapshotRepo(session: Session): Promise<SnapshotRepo> {
  if (session.orgType !== "customer") throw new ActionError("The dashboard is for businesses.");
  return isDemoMode ? demoSnapshots(session.orgId) : supabaseSnapshots(session.orgId);
}

type Row = {
  section: Figure["section"]; kpi: string; kind: FigureKind; position: number; label: string; value: string | number | null;
  display: string; note: string | null; tone: Tone | null; source_ids: string[]; set_hash: string; as_of: string;
};

async function supabaseSnapshots(org: string): Promise<SnapshotRepo> {
  const db = await createClient();
  return {
    async load() {
      const { data, error } = await db.from("metric_snapshots").select("*").eq("org_id", org).order("section").order("position");
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Row[];
      if (!rows.length) return null;
      return {
        asOf: rows.reduce((a, r) => (r.as_of > a ? r.as_of : a), rows[0].as_of),
        hash: rows[0].set_hash,
        figures: rows.map((r) => ({
          section: r.section, key: r.kpi, kind: r.kind, position: r.position, label: r.label, value: r.value == null ? null : Number(r.value),
          display: r.display, note: r.note, tone: r.tone, sources: r.source_ids ?? [],
        })),
      };
    },
    async save(s) {
      const { error } = await db.rpc("save_metric_snapshots", { org, hash: s.hash, figures: s.figures });
      if (error) throw new Error(error.message);
    },
  };
}

const g = globalThis as unknown as { __smbDemoSnapshots?: Record<string, Snapshot> };
const store = () => (g.__smbDemoSnapshots ??= {});

function demoSnapshots(org: string): SnapshotRepo {
  return {
    async load() {
      return store()[org] ?? null;
    },
    async save(s) {
      store()[org] = structuredClone(s);
    },
  };
}
