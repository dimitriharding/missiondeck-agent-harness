"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { TaskCard } from "./TaskCard";

const COLUMNS = [
  { status: "inbox", label: "Inbox", accent: "text-slate-400" },
  { status: "assigned", label: "Assigned", accent: "text-sky-400" },
  { status: "in_progress", label: "In Progress", accent: "text-amber-400" },
  { status: "review", label: "Review", accent: "text-violet-400" },
  { status: "done", label: "Done", accent: "text-emerald-400" },
] as const;

export function TaskBoard({
  onSelectTask,
}: {
  onSelectTask?: (taskId: string) => void;
}) {
  return (
    <div className="glass-panel flex gap-1 overflow-x-auto p-3">
      {COLUMNS.map((col) => (
        <TaskColumn
          key={col.status}
          status={col.status}
          label={col.label}
          accent={col.accent}
          onSelectTask={onSelectTask}
        />
      ))}
    </div>
  );
}

function TaskColumn({
  status,
  label,
  accent,
  onSelectTask,
}: {
  status: string;
  label: string;
  accent: string;
  onSelectTask?: (taskId: string) => void;
}) {
  const tasks = useQuery(api.tasks.listTasksByStatus, {
    status: status as "inbox" | "assigned" | "in_progress" | "review" | "done",
  });

  return (
    <div className="min-w-[220px] flex-1 rounded-lg bg-white/[0.03] p-2">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className={`text-xs font-semibold uppercase tracking-wider ${accent}`}>
          {label}
        </h3>
        <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-400">
          {tasks?.length ?? 0}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        {tasks?.map((task) => (
          <TaskCard
            key={task._id}
            task={task}
            onClick={() => onSelectTask?.(task._id)}
          />
        ))}
        {tasks?.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-700/50 p-4 text-center text-xs text-slate-600">
            No tasks
          </div>
        )}
      </div>
    </div>
  );
}
