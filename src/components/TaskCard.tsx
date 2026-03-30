"use client";

const PRIORITY_DOTS: Record<string, string> = {
  high: "bg-red-400",
  medium: "bg-amber-400",
  low: "bg-emerald-400",
};

interface Task {
  _id: string;
  title: string;
  description?: string;
  status: string;
  priority: string;
  assigneeName?: string;
  assigneeStatus?: string;
  updatedAt: number;
}

function timeAgo(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return `${Math.floor(diff / 86_400_000)}d`;
}

export function TaskCard({
  task,
  onClick,
}: {
  task: Task;
  onClick?: () => void;
}) {
  return (
    <div
      className="glass-card cursor-pointer p-3 transition-all hover:border-sky-400/40 hover:bg-white/[0.06]"
      onClick={onClick}
    >
      <div className="mb-1 text-sm font-medium text-slate-100">
        {task.title}
      </div>

      {task.description && (
        <div className="mb-2 line-clamp-2 text-xs text-slate-400">
          {task.description}
        </div>
      )}

      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-slate-400">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${PRIORITY_DOTS[task.priority] ?? "bg-slate-500"}`}
            />
            {task.priority}
          </span>
          {task.assigneeName && (
            <span className="text-sky-400/70">{task.assigneeName}</span>
          )}
        </div>
        <span className="text-slate-500">{timeAgo(task.updatedAt)}</span>
      </div>
    </div>
  );
}
