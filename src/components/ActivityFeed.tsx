"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

const TYPE_LABELS: Record<string, { label: string; color: string }> = {
  task_created: { label: "Created", color: "text-sky-400" },
  task_status_updated: { label: "Status", color: "text-amber-400" },
  task_details_updated: { label: "Updated", color: "text-slate-300" },
  task_message_added: { label: "Comment", color: "text-violet-400" },
  task_document_uploaded: { label: "Upload", color: "text-emerald-400" },
  agent_activity: { label: "Activity", color: "text-cyan-400" },
};

function timeAgo(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function ActivityFeed() {
  const activities = useQuery(api.tasks.listActivities, { limit: 20 });

  return (
    <div className="glass-panel flex flex-col overflow-hidden p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
        Activity
      </h3>
      <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto">
        {activities?.map((activity) => {
          const typeInfo = TYPE_LABELS[activity.type] ?? {
            label: activity.type,
            color: "text-slate-400",
          };
          return (
            <div
              key={activity._id}
              className="rounded-lg bg-white/[0.03] px-3 py-2"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className={`font-medium ${typeInfo.color}`}>
                  {typeInfo.label}
                </span>
                <span className="text-slate-500">
                  {timeAgo(activity.createdAt)}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-300">
                {activity.text}
              </div>
              {activity.actorAgentName && (
                <div className="mt-0.5 text-[11px] text-slate-500">
                  by {activity.actorAgentName}
                </div>
              )}
            </div>
          );
        })}
        {activities?.length === 0 && (
          <div className="py-6 text-center text-xs text-slate-600">
            No activity yet
          </div>
        )}
      </div>
    </div>
  );
}
