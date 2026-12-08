// Demo mode's event log, kept in server memory. The database writes the real one with triggers
// (supabase/migrations); in demo mode each store calls demoLog() when it changes something.
import "server-only";
import type { EventEntry } from "./domain";

const g = globalThis as unknown as { __smbDemoEvents?: EventEntry[] };
const events = () => (g.__smbDemoEvents ??= []);

export function demoLog(e: Omit<EventEntry, "id" | "at" | "orgName" | "actorLabel"> & { actorLabel?: string }) {
  events().unshift({ ...e, id: String(events().length + 1), at: new Date().toISOString(), orgName: null, actorLabel: e.actorLabel ?? "System" });
}

export const demoEvents = (): EventEntry[] => structuredClone(events());
