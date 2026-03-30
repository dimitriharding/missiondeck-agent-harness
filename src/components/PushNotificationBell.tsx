"use client";

import { usePushNotifications } from "../hooks/usePushNotifications";

export default function PushNotificationBell() {
  const { supported, permission, isSubscribed, isLoading, subscribe, unsubscribe } = usePushNotifications();

  if (!supported) return null;

  const handleClick = () => {
    if (isSubscribed) {
      unsubscribe();
    } else {
      subscribe();
    }
  };

  const label = isLoading
    ? "Loading…"
    : isSubscribed
    ? "Notifications on — click to disable"
    : permission === "denied"
    ? "Notifications blocked in browser settings"
    : "Enable push notifications";

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={isLoading || permission === "denied"}
      onClick={handleClick}
      className={`rounded-lg border px-3 py-1.5 text-center text-xs font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 disabled:cursor-not-allowed disabled:opacity-40 ${
        isSubscribed
          ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
          : "border-sky-300/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
      }`}
    >
      {isLoading ? "…" : isSubscribed ? "🔔" : "🔕"}
    </button>
  );
}
