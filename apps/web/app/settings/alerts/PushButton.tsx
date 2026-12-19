"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { savePushSubscriptionAction } from "./actions";

type State = "idle" | "working" | "on" | "denied" | "unsupported" | "error";

function base64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks for notification permission, registers the service worker and saves the subscription. */
export function PushButton({ publicKey, active }: { publicKey: string | null; active: boolean }) {
  const [state, setState] = useState<State>(active ? "on" : "idle");

  // Feature detection runs after mount. Reading window during render would make server and client HTML differ.
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    setSupported("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  }, []);

  async function enable() {
    if (!publicKey) return setState("error");
    setState("working");
    try {
      if (!supported) return setState("unsupported");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64ToBytes(publicKey),
      });
      const result = await savePushSubscriptionAction(JSON.stringify(sub.toJSON()));
      setState(result.ok ? "on" : "error");
    } catch {
      setState("error");
    }
  }

  if (supported === false && state === "idle") {
    return (
      <p className="text-sm text-muted">
        Browser notifications are not supported in this browser. On iPhone and iPad they work only after you
        add ForkFirst to your Home Screen.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {state === "on" ? (
        <p className="text-sm text-success">Browser notifications are on for this browser.</p>
      ) : null}
      {state === "denied" ? (
        <p className="text-sm text-danger">
          Notifications are blocked for this site. Turn them on in your browser&apos;s site settings, then try
          again.
        </p>
      ) : null}
      {state === "unsupported" ? (
        <p className="text-sm text-muted">This browser cannot receive web push.</p>
      ) : null}
      {state === "error" ? (
        <p className="text-sm text-danger">Could not turn on notifications. Try again.</p>
      ) : null}
      {state !== "on" ? (
        <Button type="button" onClick={enable} disabled={state === "working"} aria-busy={state === "working"}>
          Turn on browser notifications
        </Button>
      ) : null}
    </div>
  );
}
