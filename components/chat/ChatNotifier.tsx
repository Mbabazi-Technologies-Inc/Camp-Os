"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff, BellRing } from "lucide-react";

type Item = { id: string; title: string; body: string; href: string; at: string };

/** Fired when someone allows notifications, so the device is connected straight away. */
const ALLOWED = "notifications-allowed";

/** Asks the browser for this device's address and saves it. True once the server can reach it. */
async function connectDevice(pushKey: string): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || Notification.permission !== "granted") return false;
  const { pushManager } = await navigator.serviceWorker.ready;
  const wanted = Uint8Array.from(atob(pushKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  let subscription = await pushManager.getSubscription();
  const current = subscription?.options.applicationServerKey;
  if (subscription && current && String(new Uint8Array(current)) !== String(wanted)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  const res = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription),
  });
  return res.ok;
}

/**
 * Checks for new chat activity every 15 seconds on any page. Puts the unread
 * count in the browser tab, refreshes the sidebar when something arrives,
 * and (once allowed) shows a notification for @mentions and direct messages
 * while you're looking at something else. When the server can reach this device
 * itself (`pushKey`), it does that instead, even with the app closed.
 */
export function ChatNotifier({ initialUnread, pushKey }: { initialUnread: number; pushKey: string | null }) {
  const router = useRouter();
  const since = useRef(new Date().toISOString());
  const unread = useRef(initialUnread);
  const shown = useRef(new Set<string>());
  const pushed = useRef(false);

  useEffect(() => {
    if (!pushKey) return;
    const start = () =>
      connectDevice(pushKey)
        .then((connected) => {
          pushed.current = connected;
        })
        .catch(() => {
          // The checks below still work while the app is open.
        });
    start();
    window.addEventListener(ALLOWED, start);
    return () => window.removeEventListener(ALLOWED, start);
  }, [pushKey]);

  useEffect(() => {
    // Keep "(3) " in front of whatever title the current page sets.
    const setTitle = (n: number) => {
      const base = document.title.replace(/^\(\d+\)\s*/, "").trim();
      // Wait for the page's own title; never write a title the browser will
      // normalise differently (that would trigger the observer forever).
      if (!base) return;
      const next = n > 0 ? `(${n}) ${base}` : base;
      if (document.title.trim() !== next) document.title = next;
    };
    setTitle(unread.current);
    const observer = new MutationObserver(() => setTitle(unread.current));
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });

    async function check() {
      try {
        const res = await fetch(`/api/chat/notify?since=${encodeURIComponent(since.current)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data: { unread: number; items: Item[] } = await res.json();
        if (data.unread !== unread.current) {
          unread.current = data.unread;
          router.refresh();
        }
        setTitle(data.unread);
        for (const item of data.items) {
          since.current = item.at > since.current ? item.at : since.current;
          if (shown.current.has(item.id)) continue;
          shown.current.add(item.id);
          const away = document.hidden || !window.location.pathname.startsWith(item.href.split("?")[0]);
          if (away && !pushed.current && "Notification" in window && Notification.permission === "granted") {
            const note = new Notification(item.title, { body: item.body, tag: item.id, icon: "/icons/icon-192.png" });
            note.onclick = () => {
              window.focus();
              router.push(item.href);
              note.close();
            };
          }
        }
      } catch {
        // Offline or mid-deploy: try again next time.
      }
    }

    const timer = setInterval(check, 15_000);
    return () => {
      clearInterval(timer);
      observer.disconnect();
    };
  }, [router]);

  return null;
}

/** Lets someone turn on notifications. An iPhone only allows them once the app is on the home screen. */
export function NotificationToggle({ className = "" }: { className?: string }) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported" | "iphone" | null>(null);

  useEffect(() => {
    // Read after mount: the server can't know the browser's setting.
    const value = "Notification" in window ? Notification.permission : /iPhone|iPad/.test(navigator.userAgent) ? "iphone" : "unsupported";
    const id = requestAnimationFrame(() => setPermission(value));
    return () => cancelAnimationFrame(id);
  }, []);

  if (permission === null || permission === "unsupported") return null;
  if (permission === "iphone") {
    return <span className={className}>For notifications, tap Share, then Add to Home Screen, and open it from there.</span>;
  }
  if (permission === "granted") {
    return (
      <span className={className} title="You'll be notified about messages to you, new tasks and urgent emails">
        <BellRing size={14} /> Notifications on
      </span>
    );
  }
  if (permission === "denied") {
    return (
      <span className={className} title="Turn them on in your browser's site settings">
        <BellOff size={14} /> Notifications blocked
      </span>
    );
  }
  return (
    <button type="button" className={className} onClick={() =>
        Notification.requestPermission().then((answer) => {
          setPermission(answer);
          if (answer === "granted") window.dispatchEvent(new Event(ALLOWED));
        })
      }>
      <Bell size={14} /> Turn on notifications
    </button>
  );
}
