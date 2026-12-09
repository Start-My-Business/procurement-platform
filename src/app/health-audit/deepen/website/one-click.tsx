"use client";
// "Connect with WordPress": opens WordPress's own approval screen in a popup (or this window if
// popups are blocked). When the owner approves, the callback tells this page and closes.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { startWordPressConnectAction } from "../../actions";

export function OneClickConnect({ label }: { label: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== "smb-wp" || typeof e.data.href !== "string" || !e.data.href.startsWith("/health-audit/")) return;
      setWaiting(false);
      router.push(e.data.href);
      router.refresh();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

  const connect = () => {
    setError(null);
    // Open the window now, while the click still counts, or browsers block it.
    const w = window.open("about:blank", "smb-wordpress", "popup,width=640,height=760");
    start(async () => {
      const r = await startWordPressConnectAction(Boolean(w));
      if (!r.url) {
        w?.close();
        setError(r.error ?? "Something went wrong. Try again.");
        return;
      }
      if (w) {
        w.location.href = r.url;
        setWaiting(true);
      } else {
        window.location.href = r.url;
      }
    });
  };

  return (
    <div className="space-y-3">
      <Button type="button" onClick={connect} disabled={pending}>
        {pending ? "Opening WordPress…" : label}
      </Button>
      {waiting && (
        <p role="status" className="text-[13px] text-muted">
          Approve the connection in the WordPress window. If you can’t see it, check it didn’t open behind this one.
        </p>
      )}
      {error && (
        <div role="alert">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
    </div>
  );
}
