"use client";

import { useState, useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatRelativeTime(ts: number): string {
  if (!ts || ts <= 0) return "—";
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return "just now";
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// Dynamic color palette for agents — assigned in order of appearance
const PALETTE = ["#38bdf8", "#34d399", "#a78bfa", "#fb923c", "#f472b6", "#fbbf24", "#94a3b8", "#6ee7b7", "#f87171"];
const AGENT_COLORS: Record<string, string> = {};

function agentColor(name: string): string {
  if (!AGENT_COLORS[name]) {
    AGENT_COLORS[name] = PALETTE[Object.keys(AGENT_COLORS).length % PALETTE.length];
  }
  return AGENT_COLORS[name] ?? "#6b7280";
}

const STATUS_LABELS: Record<string, string> = {
  inbox: "Inbox",
  assigned: "Assigned",
  in_progress: "In Progress",
  review: "Review",
  done: "Done",
};

// ─── Activity Heatmap ─────────────────────────────────────────────────────────

type HeatmapProps = {
  activities: Array<{ createdAt: number; actorAgentId?: string | null }>;
  selectedAgentId: string | null;
  agents: Array<{ _id: string; name: string }>;
};

function ActivityHeatmap({ activities, selectedAgentId, agents }: HeatmapProps) {
  const [hoveredDay, setHoveredDay] = useState<{ date: string; count: number; x: number; y: number } | null>(null);

  const days = useMemo(() => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const result: { date: string; ts: number; count: number }[] = [];
    for (let i = 89; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      const dayStart = d.getTime();
      const dayEnd = dayStart + 86400000;
      const count = activities.filter(
        (a) =>
          a.createdAt >= dayStart &&
          a.createdAt < dayEnd &&
          (!selectedAgentId || a.actorAgentId === selectedAgentId),
      ).length;
      result.push({
        date: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        ts: dayStart,
        count,
      });
    }
    return result;
  }, [activities, selectedAgentId]);

  const maxCount = Math.max(...days.map((d) => d.count), 1);

  function cellColor(count: number): string {
    if (count === 0) return "#1c1c22";
    const intensity = Math.min(count / maxCount, 1);
    if (intensity < 0.25) return "#1e3a5f";
    if (intensity < 0.5) return "#1d4ed8";
    if (intensity < 0.75) return "#3b82f6";
    return "#60a5fa";
  }

  // Group into weeks (columns of 7)
  const weeks: typeof days[] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  // Month labels
  const monthLabels: { label: string; col: number }[] = [];
  weeks.forEach((week, wi) => {
    const firstDay = week[0];
    const d = new Date(firstDay.ts);
    if (d.getDate() <= 7) {
      monthLabels.push({
        label: d.toLocaleDateString("en-US", { month: "short" }),
        col: wi,
      });
    }
  });

  return (
    <div className="relative overflow-x-auto">
      {/* Month labels */}
      <div className="mb-1 flex" style={{ paddingLeft: 0 }}>
        {weeks.map((_, wi) => {
          const label = monthLabels.find((m) => m.col === wi);
          return (
            <div key={wi} className="shrink-0" style={{ width: 14, marginRight: 2 }}>
              {label && (
                <span className="text-[9px] text-zinc-500">{label.label}</span>
              )}
            </div>
          );
        })}
      </div>
      {/* Day-of-week labels + grid */}
      <div className="flex items-start gap-0">
        {/* DOW labels */}
        <div className="mr-1 flex flex-col gap-[2px]" style={{ marginTop: 0 }}>
          {["", "M", "", "W", "", "F", ""].map((d, i) => (
            <div
              key={i}
              className="text-[9px] text-zinc-600"
              style={{ height: 12, lineHeight: "12px", width: 10 }}
            >
              {d}
            </div>
          ))}
        </div>
        {/* Grid */}
        <div className="flex gap-[2px]">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-[2px]">
              {week.map((day, di) => (
                <div
                  key={di}
                  className="rounded-[2px] cursor-default transition-opacity hover:opacity-80"
                  style={{
                    width: 12,
                    height: 12,
                    backgroundColor: cellColor(day.count),
                  }}
                  onMouseEnter={(e) => {
                    const rect = (e.target as HTMLElement).getBoundingClientRect();
                    setHoveredDay({ date: day.date, count: day.count, x: rect.left, y: rect.top });
                  }}
                  onMouseLeave={() => setHoveredDay(null)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      {hoveredDay && (
        <div
          className="pointer-events-none fixed z-50 rounded-md border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200 shadow-xl"
          style={{ left: hoveredDay.x + 16, top: hoveredDay.y - 30 }}
        >
          <span className="font-medium">{hoveredDay.date}</span>
          <span className="ml-2 text-zinc-400">{hoveredDay.count} actions</span>
        </div>
      )}
    </div>
  );
}

// ─── Agent Drawer ─────────────────────────────────────────────────────────────

type AgentStat = {
  _id: string;
  name: string;
  role: string;
  status: string;
  avatarUrl: string | null;
  total: number;
  done: number;
  inProgress: number;
  review: number;
  assigned: number;
  inbox: number;
  doneThisWeek: number;
};

type AgentDrawerProps = {
  agent: AgentStat;
  tasks: Array<{
    _id: string;
    title: string;
    status: string;
    priority?: string;
    updatedAt: number;
  }>;
  onClose: () => void;
};

function AgentDrawer({ agent, tasks, onClose }: AgentDrawerProps) {
  const barData = [
    { name: "Done", value: agent.done, color: "#34d399" },
    { name: "Review", value: agent.review, color: "#fbbf24" },
    { name: "In Progress", value: agent.inProgress, color: "#38bdf8" },
    { name: "Assigned", value: agent.assigned, color: "#a78bfa" },
    { name: "Inbox", value: agent.inbox, color: "#6b7280" },
  ].filter((d) => d.value > 0);

  const recentTasks = [...tasks]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);

  const statusStyle: Record<string, string> = {
    done: "text-emerald-400",
    review: "text-amber-400",
    in_progress: "text-sky-400",
    assigned: "text-violet-400",
    inbox: "text-zinc-400",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end" onClick={onClose}>
      <div
        className="relative h-full w-full max-w-sm border-l border-white/10 bg-zinc-950 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-zinc-950 px-5 py-4">
          <div className="flex items-center gap-3">
            {agent.avatarUrl ? (
              <img src={agent.avatarUrl} alt={agent.name} className="h-9 w-9 rounded-full object-cover" />
            ) : (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold"
                style={{ backgroundColor: agentColor(agent.name) + "30", color: agentColor(agent.name) }}
              >
                {agent.name[0]}
              </div>
            )}
            <div>
              <p className="font-semibold text-white">{agent.name}</p>
              <p className="text-xs text-zinc-400">{agent.role}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="space-y-6 p-5">
          {/* This week */}
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
              This week
            </p>
            <p className="text-2xl font-bold text-white">
              {agent.doneThisWeek}
              <span className="ml-1 text-sm font-normal text-zinc-400">tasks done</span>
            </p>
          </div>

          {/* Task status breakdown */}
          {barData.length > 0 && (
            <div>
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                Task breakdown
              </p>
              <ResponsiveContainer width="100%" height={120}>
                <BarChart data={barData} layout="vertical" margin={{ left: -10, right: 10 }}>
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={75}
                    tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    contentStyle={{
                      background: "#18181b",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 6,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "#e4e4e7" }}
                    itemStyle={{ color: "#a1a1aa" }}
                  />
                  <Bar dataKey="value" radius={[0, 3, 3, 0]}>
                    {barData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Recent tasks */}
          <div>
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
              Recent tasks
            </p>
            <div className="space-y-2">
              {recentTasks.length === 0 && (
                <p className="text-sm text-zinc-500">No tasks yet.</p>
              )}
              {recentTasks.map((task) => (
                <div
                  key={task._id}
                  className="rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2"
                >
                  <p className="text-sm text-zinc-200 leading-snug">{task.title}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className={`text-[10px] font-medium ${statusStyle[task.status] ?? "text-zinc-400"}`}>
                      {STATUS_LABELS[task.status] ?? task.status}
                    </span>
                    <span className="text-[10px] text-zinc-600">
                      {formatRelativeTime(task.updatedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main TrackPage ────────────────────────────────────────────────────────────

export function TrackPage() {
  const stats = useQuery(api.tasks.getTrackStats);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [drawerAgent, setDrawerAgent] = useState<AgentStat | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<string>("all");
  const [calView, setCalView] = useState<"week" | "month">("week");

  // Stable timestamp — must not recalculate on every render or Convex resets to loading state
  const ninetyDaysAgo = useMemo(() => Date.now() - 90 * 24 * 60 * 60 * 1000, []);

  const activities = useQuery(api.tasks.listActivitiesFiltered, {
    limit: 500,
    since: ninetyDaysAgo,
  });

  const allTasks = useQuery(api.tasks.listAllTasksForTrack, {
    agentId: drawerAgent ? (drawerAgent._id as Id<"agents">) : undefined,
  });

  const filteredActivities = useMemo(() => {
    if (!activities) return [];
    if (timelineFilter === "all") return activities;
    return activities.filter((a) => {
      const agent = stats?.agentStats.find((ag) => ag._id === a.actorAgentId);
      return agent?.name.toLowerCase() === timelineFilter;
    });
  }, [activities, timelineFilter, stats]);

  const calendarDays = useMemo(() => {
    const now = new Date();
    if (calView === "week") {
      const days = [];
      const startOfWeek = new Date(now);
      startOfWeek.setDate(now.getDate() - now.getDay());
      for (let i = 0; i < 7; i++) {
        const d = new Date(startOfWeek);
        d.setDate(startOfWeek.getDate() + i);
        d.setHours(0, 0, 0, 0);
        const dayEnd = d.getTime() + 86400000;
        const tasksDone = stats
          ? (allTasks ?? []).filter(
              (t) =>
                t.status === "done" &&
                t.updatedAt >= d.getTime() &&
                t.updatedAt < dayEnd,
            ).length
          : 0;
        days.push({
          label: d.toLocaleDateString("en-US", { weekday: "short" }),
          date: d.getDate(),
          isToday: d.toDateString() === now.toDateString(),
          tasksDone,
        });
      }
      return days;
    } else {
      // month view
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const days = [];
      for (let i = 0; i < firstDay.getDay(); i++) {
        days.push(null); // padding
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(now.getFullYear(), now.getMonth(), d);
        const dayEnd = date.getTime() + 86400000;
        const tasksDone = (allTasks ?? []).filter(
          (t) =>
            t.status === "done" &&
            t.updatedAt >= date.getTime() &&
            t.updatedAt < dayEnd,
        ).length;
        days.push({
          label: d.toString(),
          date: d,
          isToday: date.toDateString() === now.toDateString(),
          tasksDone,
        });
      }
      return days;
    }
  }, [calView, allTasks, stats]);

  const loading = !stats || !activities;

  return (
    <div className="min-h-screen bg-black text-zinc-200">
      {/* Top bar */}
      <div className="sticky top-0 z-20 border-b border-white/10 bg-black/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <a
            href="/"
            className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition"
          >
            ← Board
          </a>
          <span className="text-zinc-700">/</span>
          <h1 className="text-sm font-semibold text-zinc-100">Agent Activity</h1>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-6 space-y-8">
        {loading ? (
          <div className="flex h-48 items-center justify-center text-sm text-zinc-500">
            Loading...
          </div>
        ) : (
          <>
            {/* ─── Overview Cards ─── */}
            <section>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MetricCard label="Total Tasks" value={stats.totalTasks} />
                <MetricCard label="Done This Week" value={stats.doneThisWeek} accent="emerald" />
                <MetricCard label="In Review" value={stats.inReview} accent="amber" />
                <MetricCard label="Active Agents" value={stats.activeAgents} accent="sky" />
              </div>
              {stats.totalCostThisWeek > 0 && (
                <p className="mt-2 text-right text-[11px] text-zinc-600">
                  Token cost this week:{" "}
                  <span className="text-zinc-400">${stats.totalCostThisWeek.toFixed(4)}</span>
                </p>
              )}
            </section>

            {/* ─── Activity Heatmap ─── */}
            <section>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  Activity — last 90 days
                </h2>
                <div className="flex gap-1">
                  <button
                    onClick={() => setSelectedAgentId(null)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition ${
                      !selectedAgentId
                        ? "bg-white/10 text-white"
                        : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    All
                  </button>
                  {stats.agentStats.map((ag) => (
                    <button
                      key={ag._id}
                      onClick={() =>
                        setSelectedAgentId(ag._id === selectedAgentId ? null : ag._id)
                      }
                      className={`rounded px-2 py-0.5 text-[10px] font-medium transition ${
                        selectedAgentId === ag._id
                          ? "text-white"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                      style={
                        selectedAgentId === ag._id
                          ? { background: agentColor(ag.name) + "40", color: agentColor(ag.name) }
                          : {}
                      }
                    >
                      {ag.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-white/5 bg-zinc-950 p-4">
                <ActivityHeatmap
                  activities={activities}
                  selectedAgentId={selectedAgentId}
                  agents={stats.agentStats}
                />
              </div>
            </section>

            {/* ─── Main content grid ─── */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Activity Timeline */}
              <section className="lg:col-span-2">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                    Timeline
                  </h2>
                  <select
                    value={timelineFilter}
                    onChange={(e) => setTimelineFilter(e.target.value)}
                    className="rounded border border-white/10 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 focus:outline-none"
                  >
                    <option value="all">All agents</option>
                    {stats.agentStats.map((ag) => (
                      <option key={ag._id} value={ag.name.toLowerCase()}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="rounded-xl border border-white/5 bg-zinc-950 divide-y divide-white/[0.04] max-h-[480px] overflow-y-auto">
                  {filteredActivities.length === 0 && (
                    <p className="p-4 text-sm text-zinc-500">No activity found.</p>
                  )}
                  {filteredActivities.slice(0, 60).map((activity) => (
                    <div key={activity._id} className="flex items-start gap-3 px-4 py-3">
                      {activity.actorAgentAvatarUrl ? (
                        <img
                          src={activity.actorAgentAvatarUrl}
                          alt={activity.actorAgentName ?? ""}
                          className="mt-0.5 h-6 w-6 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <div
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                          style={{
                            background: agentColor(activity.actorAgentName ?? "") + "30",
                            color: agentColor(activity.actorAgentName ?? ""),
                          }}
                        >
                          {(activity.actorAgentName ?? "?")[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-zinc-300 leading-snug">{activity.text}</p>
                        <div className="mt-0.5 flex items-center gap-2">
                          {activity.actorAgentName && (
                            <span
                              className="text-[10px] font-medium"
                              style={{ color: agentColor(activity.actorAgentName) }}
                            >
                              {activity.actorAgentName}
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-600">
                            {formatRelativeTime(activity.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Agent Cards */}
              <section>
                <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  Agents
                </h2>
                <div className="space-y-2">
                  {stats.agentStats.map((agent) => (
                    <button
                      key={agent._id}
                      onClick={() => setDrawerAgent(agent as AgentStat)}
                      className="w-full rounded-xl border border-white/5 bg-zinc-950 px-4 py-3 text-left transition hover:bg-white/[0.04] hover:border-white/10"
                    >
                      <div className="flex items-center gap-3">
                        {agent.avatarUrl ? (
                          <img
                            src={agent.avatarUrl}
                            alt={agent.name}
                            className="h-8 w-8 rounded-full object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold"
                            style={{
                              background: agentColor(agent.name) + "30",
                              color: agentColor(agent.name),
                            }}
                          >
                            {agent.name[0]}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-medium text-zinc-100">{agent.name}</p>
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                agent.status === "busy"
                                  ? "bg-amber-400"
                                  : agent.status === "online"
                                  ? "bg-emerald-400"
                                  : "bg-zinc-600"
                              }`}
                            />
                          </div>
                          <p className="text-[11px] text-zinc-500">{agent.role}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-zinc-200">{agent.done}</p>
                          <p className="text-[10px] text-zinc-600">done</p>
                        </div>
                      </div>
                      {/* Mini progress bar */}
                      {agent.total > 0 && (
                        <div className="mt-2.5 flex h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className="bg-emerald-500"
                            style={{ width: `${(agent.done / agent.total) * 100}%` }}
                          />
                          <div
                            className="bg-amber-400"
                            style={{ width: `${(agent.review / agent.total) * 100}%` }}
                          />
                          <div
                            className="bg-sky-400"
                            style={{ width: `${(agent.inProgress / agent.total) * 100}%` }}
                          />
                        </div>
                      )}
                      <div className="mt-1 flex gap-3 text-[10px] text-zinc-600">
                        <span>{agent.total} total</span>
                        <span className="text-emerald-500/80">{agent.done} done</span>
                        {agent.inProgress > 0 && (
                          <span className="text-sky-400/80">{agent.inProgress} active</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </div>

            {/* ─── Calendar ─── */}
            <section>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  Calendar
                </h2>
                <div className="flex rounded-lg border border-white/10 overflow-hidden text-xs">
                  <button
                    onClick={() => setCalView("week")}
                    className={`px-3 py-1 transition ${calView === "week" ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"}`}
                  >
                    Week
                  </button>
                  <button
                    onClick={() => setCalView("month")}
                    className={`px-3 py-1 transition ${calView === "month" ? "bg-white/10 text-white" : "text-zinc-500 hover:text-zinc-300"}`}
                  >
                    Month
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-white/5 bg-zinc-950 p-4">
                {calView === "week" ? (
                  <div className="grid grid-cols-7 gap-2">
                    {(calendarDays as Array<{ label: string; date: number; isToday: boolean; tasksDone: number }>).map(
                      (day, i) => (
                        <div
                          key={i}
                          className={`rounded-lg border p-2 text-center ${
                            day.isToday
                              ? "border-sky-500/40 bg-sky-500/10"
                              : "border-white/5 bg-white/[0.02]"
                          }`}
                        >
                          <p
                            className={`text-[10px] font-medium uppercase tracking-wide ${day.isToday ? "text-sky-300" : "text-zinc-500"}`}
                          >
                            {day.label}
                          </p>
                          <p className={`text-lg font-semibold ${day.isToday ? "text-white" : "text-zinc-300"}`}>
                            {day.date}
                          </p>
                          {day.tasksDone > 0 && (
                            <p className="mt-1 text-[10px] text-emerald-400">
                              {day.tasksDone} done
                            </p>
                          )}
                        </div>
                      ),
                    )}
                  </div>
                ) : (
                  <div>
                    <div className="mb-2 grid grid-cols-7 gap-1 text-center">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                        <div key={d} className="text-[10px] font-medium uppercase text-zinc-600">
                          {d}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {calendarDays.map((day, i) =>
                        day === null ? (
                          <div key={i} />
                        ) : (
                          <div
                            key={i}
                            className={`rounded-lg p-1.5 text-center ${
                              (day as { isToday: boolean }).isToday
                                ? "bg-sky-500/15 ring-1 ring-sky-500/30"
                                : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <p
                              className={`text-xs ${(day as { isToday: boolean }).isToday ? "font-bold text-sky-300" : "text-zinc-400"}`}
                            >
                              {(day as { date: number }).date}
                            </p>
                            {(day as { tasksDone: number }).tasksDone > 0 && (
                              <span className="mt-0.5 block h-1 w-1 rounded-full bg-emerald-400 mx-auto" />
                            )}
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>

      {/* Agent Drawer */}
      {drawerAgent && allTasks && (
        <AgentDrawer
          agent={drawerAgent}
          tasks={allTasks.filter((t) => true)} // already filtered by agentId query
          onClose={() => setDrawerAgent(null)}
        />
      )}
    </div>
  );
}

// ─── MetricCard ───────────────────────────────────────────────────────────────

function MetricCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: "emerald" | "amber" | "sky";
}) {
  const accentMap: Record<string, string> = {
    emerald: "text-emerald-400",
    amber: "text-amber-400",
    sky: "text-sky-400",
  };
  const accentColor = accent ? (accentMap[accent] ?? "text-white") : "text-white";

  return (
    <div className="rounded-xl border border-white/5 bg-zinc-950 px-4 py-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${accentColor}`}>{value}</p>
    </div>
  );
}
