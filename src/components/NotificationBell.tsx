"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useState } from "react";

export function NotificationBell() {
  const notifications = useQuery(api.tasks.listRecentNotifications, {
    limit: 20,
  });
  const markRead = useMutation(api.tasks.markNotificationRead);
  const [open, setOpen] = useState(false);

  const unreadCount = notifications?.filter((n) => !n.readAt).length ?? 0;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="relative rounded-lg px-2.5 py-1.5 text-sm text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200"
      >
        <svg
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
          />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-sky-500 text-[9px] font-bold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="glass-panel absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden">
          <div className="border-b border-slate-700/40 px-3 py-2">
            <span className="text-xs font-semibold text-slate-300">
              Notifications
            </span>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications?.map((n) => (
              <div
                key={n._id}
                className={`border-b border-slate-700/20 px-3 py-2.5 ${!n.readAt ? "bg-sky-500/5" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">
                    {n.title}
                  </span>
                  {!n.readAt && (
                    <button
                      onClick={() => markRead({ notificationId: n._id })}
                      className="text-[10px] text-sky-400 hover:underline"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-400">{n.body}</p>
              </div>
            ))}
            {(!notifications || notifications.length === 0) && (
              <div className="p-6 text-center text-xs text-slate-500">
                No notifications
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
