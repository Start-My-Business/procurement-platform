// Connecting accounting software or a bank feed (docs/DECISIONS.md, P3-7 and B5).
// No provider is chosen yet, so nothing here talks to Xero, QuickBooks or a bank. In demo mode
// "connecting" loads a clearly labelled sample; with a real database the owner can say they
// want it, and SMB staff see the request.
import type { Figures, Subscription } from "./domain";

export const PROVIDERS = [
  { id: "xero", name: "Xero", what: "Profit and loss, balance sheet, who owes you and who you owe." },
  { id: "quickbooks", name: "QuickBooks", what: "Profit and loss, balance sheet, who owes you and who you owe." },
  { id: "open_banking", name: "Your business bank (open banking)", what: "Regular payments, so we can spot overlapping subscriptions." },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]["id"];
export const providerName = (id: string) => PROVIDERS.find((p) => p.id === id)?.name ?? id;

export type ConnectionData = { provider: ProviderId; status: "sample" | "requested"; subscriptions: Subscription[]; figures: Figures[] };

/** Sample data for demo mode. Labelled "Sample" everywhere it appears. */
export function sampleConnection(provider: ProviderId, today = new Date()): ConnectionData {
  const y = today.getFullYear();
  const yearEnd = (n: number) => `${y - n}-03-31`;
  if (provider === "open_banking") {
    return {
      provider, status: "sample", figures: [],
      subscriptions: [
        { name: "Zoom Pro (sample)", kind: "Video calls", monthly: 13 },
        { name: "Microsoft Teams Essentials (sample)", kind: "Video calls", monthly: 4 },
        { name: "Dropbox Business (sample)", kind: "File storage", monthly: 15 },
        { name: "Google Drive storage (sample)", kind: "File storage", monthly: 8 },
        { name: "Xero (sample)", kind: "Accounting", monthly: 33 },
      ],
    };
  }
  return {
    provider, status: "sample", subscriptions: [],
    figures: [
      { periodEnd: yearEnd(1), turnover: 420_000, netProfit: 18_000, cash: 22_000, debtors: 96_000, creditors: 105_000, netAssets: 64_000, source: "sample" },
      { periodEnd: yearEnd(2), turnover: 455_000, netProfit: 31_000, cash: 35_000, debtors: 70_000, creditors: 88_000, netAssets: 71_000, source: "sample" },
    ],
  };
}
