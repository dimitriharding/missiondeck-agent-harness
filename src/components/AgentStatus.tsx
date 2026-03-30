"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

const STATUS_COLORS: Record<string, string> = {
  online: "bg-emerald-400",
  busy: "bg-amber-400",
  working: "bg-sky-400",
  coding: "bg-violet-400",
  planning: "bg-cyan-400",
  reviewing: "bg-orange-400",
  documenting: "bg-pink-400",
  qaing: "bg-rose-400",
  offline: "bg-slate-600",
};

function timeSince(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function AgentStatus() {
  const agents = useQuery(api.tasks.listAgentStatuses);

  if (!agents) {
    return <div className="text-sm text-slate-500">Loading agents...</div>;
  }

  return (
    <div className="flex flex-wrap gap-3">
      {agents.map((agent) => {
        const isOnline = agent.status !== "offline";
        return (
          <div
            key={agent._id}
            className="glass-card flex items-center gap-3 px-4 py-3"
          >
            <div className="relative">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500/25 text-sm font-bold text-sky-300">
                {agent.name.charAt(0)}
              </div>
              <div
                className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-slate-900 ${STATUS_COLORS[agent.status] ?? "bg-slate-600"} ${isOnline ? "status-pulse" : ""}`}
              />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-100">
                {agent.name}
              </div>
              <div className="text-xs text-slate-400">
                {agent.status !== "offline" ? agent.status : agent.role} &middot;{" "}
                {timeSince(agent.lastSeenAt)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
