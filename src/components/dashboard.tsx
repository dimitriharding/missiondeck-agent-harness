"use client";

import { ChangeEvent, DragEvent as ReactDragEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Streamdown } from "streamdown";
import dynamic from "next/dynamic";

const AgentFloor = dynamic(() => import("./AgentFloor"), { ssr: false });
const PushNotificationBell = dynamic(() => import("./PushNotificationBell"), { ssr: false });

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ChatFAB, ChatPanel } from "./ChatPanel";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "";
const AGENT_API_KEY = process.env.NEXT_PUBLIC_AGENT_API_KEY ?? "";

/** Fire /wake directly to the local agent backend for each @mention in text. */
function wakeLocalMentions(text: string) {
  const mentions = text.match(/@([a-zA-Z0-9_-]+)/g);
  if (!mentions || !AGENT_URL) return;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (AGENT_API_KEY) headers["Authorization"] = `Bearer ${AGENT_API_KEY}`;
  for (const m of new Set(mentions.map((s) => s.slice(1).toLowerCase()))) {
    fetch(`${AGENT_URL}/wake`, {
      method: "POST",
      headers,
      body: JSON.stringify({ agent: m, reason: `Mentioned in task: ${text.slice(0, 200)}` }),
    }).catch(() => {});
  }
}

function formatRelativeTime(ts: number): string {
  if (!ts || ts <= 0) return "—";
  const diffMs = Date.now() - ts;
  // Future timestamp (e.g. dueAt)
  if (diffMs < 0) {
    const absSec = Math.floor(-diffMs / 1000);
    if (absSec < 60) return `in ${absSec}s`;
    const absMin = Math.floor(absSec / 60);
    if (absMin < 60) return `in ${absMin}m`;
    const absHr = Math.floor(absMin / 60);
    if (absHr < 24) return `in ${absHr}h`;
    return `in ${Math.floor(absHr / 24)}d`;
  }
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

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const handler = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    mq.addEventListener("change", handler);
    // Sync initial value via a timeout to avoid calling setState synchronously in effect body
    const t = window.setTimeout(() => setIsMobile(mq.matches), 0);
    return () => {
      mq.removeEventListener("change", handler);
      window.clearTimeout(t);
    };
  }, []);
  return isMobile;
}

const COLUMNS = [
  { key: "inbox", label: "Inbox" },
  { key: "assigned", label: "Assigned" },
  { key: "in_progress", label: "In Progress" },
  { key: "review", label: "Review" },
  { key: "done", label: "Done" },
] as const;

type TaskStatus = (typeof COLUMNS)[number]["key"] | "archived";

type TaskRecord = {
  _id: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string;
  status: TaskStatus;
  priority?: "low" | "medium" | "high";
  assigneeId?: string;
  assigneeName?: string;
  assigneeStatus?: "online" | "busy" | "offline";
  dueAt?: number;
  updatedAt?: number;
};

type ActivityRecord = {
  _id: string;
  type: string;
  text: string;
  createdAt: number;
  taskId?: string;
  actorAgentId?: string;
  actorAgentName?: string;
  actorAgentRole?: string;
};

type AgentRecord = {
  _id: string;
  name: string;
  role: string;
  status: "online" | "busy" | "offline" | "coding" | "planning" | "reviewing" | "documenting" | "qaing" | "working";
  currentTaskTitle?: string;
  currentTaskStatus?: TaskStatus;
  avatarUrl?: string | null;
  lastSeenAt: number;
};

type MessageRecord = {
  _id: string;
  body: string;
  createdAt: number;
  senderName?: string;
};

type DocumentRecord = {
  _id: string;
  title: string;
  contentType?: string;
  sizeBytes?: number;
  updatedAt: number;
  url?: string | null;
};

type ActionTypeScope = "all" | "status" | "comment" | "document" | "mention" | "created";

/** Sort agents: Owner first, Main Operator second, rest after */
function agentRoleOrder(role: string): number {
  if (role === "Owner") return 0;
  if (role === "Main Operator") return 1;
  return 2;
}
function sortAgentsByRole<T extends { role: string }>(agents: T[]): T[] {
  return [...agents].sort((a, b) => agentRoleOrder(a.role) - agentRoleOrder(b.role));
}

/** Small presence dot colour — raw transport status */
const AGENT_STATUS_DOT: Record<AgentRecord["status"], string> = {
  online:      "bg-emerald-400",
  busy:        "bg-sky-400",
  offline:     "bg-zinc-500",
  coding:      "bg-sky-400",
  planning:    "bg-violet-400",
  reviewing:   "bg-teal-400",
  documenting: "bg-amber-400",
  qaing:       "bg-orange-400",
  working:     "bg-sky-400",
};

/** Richer derived state model */
type AgentState = "Working" | "Coding" | "Planning" | "Reviewing" | "Documenting" | "QAing" | "Waiting" | "Idle" | "Offline";

const AGENT_STATE_META: Record<AgentState, { label: string; cls: string }> = {
  Working:     { label: "Working",     cls: "bg-sky-500/20 text-sky-100 ring-1 ring-sky-300/35" },
  Coding:      { label: "Coding",      cls: "bg-blue-500/20 text-blue-100 ring-1 ring-blue-300/35" },
  Planning:    { label: "Planning",    cls: "bg-violet-500/18 text-violet-100 ring-1 ring-violet-300/30" },
  Reviewing:   { label: "Reviewing",   cls: "bg-teal-500/18 text-teal-100 ring-1 ring-teal-300/30" },
  Documenting: { label: "Documenting", cls: "bg-amber-500/18 text-amber-100 ring-1 ring-amber-300/30" },
  QAing:       { label: "QAing",       cls: "bg-orange-500/18 text-orange-100 ring-1 ring-orange-300/30" },
  Waiting:     { label: "Waiting",     cls: "bg-zinc-500/15 text-zinc-300 ring-1 ring-zinc-400/20" },
  Idle:        { label: "Idle",        cls: "bg-zinc-500/15 text-zinc-300 ring-1 ring-zinc-400/20" },
  Offline:     { label: "Offline",     cls: "bg-zinc-500/18 text-zinc-400 ring-1 ring-zinc-500/30" },
};

/** No heartbeat for 45 min while still marked online/busy → Offline */
const AGENT_STALE_MS = 45 * 60 * 1000;

function deriveAgentState(agent: AgentRecord): AgentState {
  if (agent.status === "offline") return "Offline";
  if (Date.now() - agent.lastSeenAt > AGENT_STALE_MS) return "Offline";
  // Explicit granular statuses take priority
  if (agent.status === "coding")      return "Coding";
  if (agent.status === "planning")    return "Planning";
  if (agent.status === "reviewing")   return "Reviewing";
  if (agent.status === "documenting") return "Documenting";
  if (agent.status === "qaing")       return "QAing";
  if (agent.status === "working")     return "Working";
  // Legacy broad statuses — derive from task context
  if (agent.currentTaskTitle) {
    if (agent.currentTaskStatus === "review") return "Reviewing";
    if (agent.currentTaskStatus === "in_progress" || agent.currentTaskStatus === "assigned") return "Working";
    return "Waiting";
  }
  if (agent.status === "busy") return "Planning";
  return "Idle";
}

function agentStateContext(agent: AgentRecord, state: AgentState): string {
  if (state === "Offline" && agent.status !== "offline") return `Stale — last seen ${formatRelativeTime(agent.lastSeenAt)}`;
  if (state === "Offline")     return "Offline";
  if (state === "Working")     return `Working on: ${agent.currentTaskTitle ?? ""}`;
  if (state === "Coding")      return `Coding: ${agent.currentTaskTitle ?? ""}`;
  if (state === "Reviewing")   return `In review: ${agent.currentTaskTitle ?? ""}`;
  if (state === "Documenting") return `Documenting: ${agent.currentTaskTitle ?? ""}`;
  if (state === "QAing")       return `QA testing: ${agent.currentTaskTitle ?? ""}`;
  if (state === "Waiting")     return `Waiting: ${agent.currentTaskTitle ?? ""}`;
  if (state === "Planning")    return "Planning next action";
  if (state === "Idle")        return "No active task";
  return "Offline";
}

const TASK_PRIORITY_STYLE: Record<NonNullable<TaskRecord["priority"]>, string> = {
  low: "bg-emerald-500/18 text-emerald-100 ring-1 ring-emerald-400/25",
  medium: "bg-amber-500/18 text-amber-100 ring-1 ring-amber-400/25",
  high: "bg-rose-500/18 text-rose-100 ring-1 ring-rose-400/30",
};

const ASSIGNEE_STATUS_DOT_STYLE: Record<NonNullable<TaskRecord["assigneeStatus"]>, string> = {
  online: "bg-emerald-400",
  busy: "bg-sky-400",
  offline: "bg-zinc-500",
};

function SkeletonLine({ widthClass = "w-full" }: { widthClass?: string }) {
  return <div className={`h-2 animate-pulse rounded bg-zinc-600/50 ${widthClass}`} />;
}

function SkeletonCard() {
  return (
    <div className="glass-card rounded-lg p-3">
      <SkeletonLine widthClass="w-2/3" />
      <div className="mt-2">
        <SkeletonLine widthClass="w-full" />
      </div>
      <div className="mt-1">
        <SkeletonLine widthClass="w-5/6" />
      </div>
    </div>
  );
}

function SetupNotice() {
  return (
    <main className="mx-auto min-h-screen max-w-4xl px-6 py-16 text-zinc-100">
      <h1 className="text-3xl font-semibold tracking-tight">MissionDeck</h1>
      <p className="mt-3 text-sm text-zinc-300">
        Convex is configured but no backend URL is set. Add `NEXT_PUBLIC_CONVEX_URL` to `.env.local`
        and run `npx convex dev`.
      </p>
    </main>
  );
}

function isQaModeEnabled() {
  if (typeof window === "undefined") {
    return false;
  }

  return new URLSearchParams(window.location.search).get("qa") === "on";
}

function shouldSimulateCreateTaskFailure() {
  if (typeof window === "undefined") {
    return false;
  }

  return isQaModeEnabled() && window.location.search.includes("qaFailCreateTask=1");
}

function shouldSimulateStatusUpdateFailure() {
  if (typeof window === "undefined") {
    return false;
  }

  return isQaModeEnabled() && window.location.search.includes("qaFailStatusUpdate=1");
}

function shouldSimulateSaveDetailsFailure() {
  if (typeof window === "undefined") {
    return false;
  }

  return isQaModeEnabled() && window.location.search.includes("qaFailSaveDetails=1");
}

function shouldSimulatePostCommentFailure() {
  if (typeof window === "undefined") {
    return false;
  }

  return isQaModeEnabled() && window.location.search.includes("qaFailPostComment=1");
}

function shouldSimulateDocumentUploadFailure() {
  if (typeof window === "undefined") {
    return false;
  }

  return isQaModeEnabled() && window.location.search.includes("qaFailDocumentUpload=1");
}

function getEnabledQaFlags() {
  if (typeof window === "undefined" || !isQaModeEnabled()) {
    return [] as string[];
  }

  const search = window.location.search;
  const flags: string[] = [];

  if (search.includes("qaFailCreateTask=1")) flags.push("qaFailCreateTask");
  if (search.includes("qaFailStatusUpdate=1")) flags.push("qaFailStatusUpdate");
  if (search.includes("qaFailSaveDetails=1")) flags.push("qaFailSaveDetails");
  if (search.includes("qaFailPostComment=1")) flags.push("qaFailPostComment");
  if (search.includes("qaFailDocumentUpload=1")) flags.push("qaFailDocumentUpload");

  return flags;
}

function KanbanColumn({
  status,
  label,
  onOpenTask,
  compact,
  filterText,
  agentScope,
}: {
  status: TaskStatus;
  label: string;
  onOpenTask: (taskId: string) => void;
  compact: boolean;
  filterText: string;
  agentScope: string;
}) {
  const tasksQuery = useQuery(api.tasks.listTasksByStatus, { status });
  const tasks = useMemo(() => ((tasksQuery ?? []) as TaskRecord[]), [tasksQuery]);
  const isLoading = tasksQuery === undefined;
  const normalizedFilter = filterText.trim().toLowerCase();
  const filteredTasks = useMemo(() => {
    let scoped = tasks;

    if (agentScope !== "all") {
      scoped = scoped.filter((task) => (task.assigneeName ?? "").toLowerCase() === agentScope.toLowerCase());
    }

    if (!normalizedFilter) {
      return scoped;
    }

    return scoped.filter((task) => {
      const assignee = (task.assigneeName ?? "").toLowerCase();
      const title = task.title.toLowerCase();
      const description = (task.description ?? "").toLowerCase();
      return (
        title.includes(normalizedFilter) ||
        description.includes(normalizedFilter) ||
        assignee.includes(normalizedFilter)
      );
    });
  }, [tasks, normalizedFilter, agentScope]);

  const hasColumnScopeFilters = agentScope !== "all" || filterText.trim().length > 0;
  const updateTaskStatus = useMutation(api.tasks.updateTaskStatus);
  const agentsForColumn = (useQuery(api.tasks.listAgentStatuses, {}) ?? []) as AgentRecord[];
  const ownerAgentId = useMemo(() => agentsForColumn.find((a) => a.role === "Owner")?._id, [agentsForColumn]);
  const agentAvatarMap = useMemo(
    () => new Map(agentsForColumn.filter((a) => a.avatarUrl).map((a) => [a.name, a.avatarUrl as string])),
    [agentsForColumn]
  );
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [statusUpdateError, setStatusUpdateError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showArchive, setShowArchive] = useState(false);

  const archivedQuery = useQuery(
    api.tasks.listTasksByStatus,
    status === "done" ? { status: "archived" as const } : "skip",
  );
  const archivedTasks = useMemo(() => ((archivedQuery ?? []) as TaskRecord[]), [archivedQuery]);

  function handleDragOver(event: ReactDragEvent<HTMLElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function handleDragEnter() {
    setIsDragOver(true);
  }

  function handleDragLeave(event: ReactDragEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  }

  function handleDrop(event: ReactDragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragOver(false);
    const taskId = event.dataTransfer.getData("text/plain");
    if (!taskId) return;
    setStatusUpdateError(null);
    setUpdatingTaskId(taskId);
    void updateTaskStatus({ taskId: taskId as never, status, actorAgentId: ownerAgentId as never })
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Unknown status update error";
        setStatusUpdateError(`Unable to move task: ${message}`);
      })
      .finally(() => setUpdatingTaskId(null));
  }

  function TaskCard({ task, dimmed = false }: { task: TaskRecord; dimmed?: boolean }) {
    return (
      <article
        key={String(task._id)}
        tabIndex={0}
        draggable={true}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", String(task._id));
          event.dataTransfer.effectAllowed = "move";
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpenTask(String(task._id));
          }
        }}
        className={`glass-card rounded-lg ${compact ? "p-2" : "p-3"} cursor-grab active:cursor-grabbing transition duration-200 motion-reduce:transition-none hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 hover:border-sky-300/35 hover:bg-slate-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 ${dimmed ? "opacity-60" : ""}`}
      >
        <button
          type="button"
          onClick={() => onOpenTask(String(task._id))}
          className="rounded text-left text-sm font-medium text-zinc-100 hover:text-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
        >
          {task.title}
        </button>
        {task.description ? (
          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
            {task.description.replace(/[#*`_~>\[\]!]/g, "").slice(0, 120)}
          </p>
        ) : null}
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-zinc-300">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-400/20 text-[10px] font-semibold uppercase text-sky-100 ring-1 ring-sky-300/30">
              {task.assigneeName && agentAvatarMap.get(task.assigneeName) ? (
                <img
                  src={agentAvatarMap.get(task.assigneeName)!}
                  alt=""
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                (task.assigneeName ?? "U").slice(0, 1)
              )}
              {task.assigneeStatus ? (
                <span
                  aria-label={`Assignee status: ${task.assigneeStatus}`}
                  title={`Assignee: ${task.assigneeStatus}`}
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-black/70 ${ASSIGNEE_STATUS_DOT_STYLE[task.assigneeStatus]}`}
                />
              ) : null}
            </span>
            <span className="truncate">{task.assigneeName ?? "Unassigned"}</span>
            {task.assigneeStatus ? <span className="sr-only">status {task.assigneeStatus}</span> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {task.dueAt ? (
              <span
                className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-sky-100 ring-1 ring-sky-300/30"
                title={`Due ${formatRelativeTime(task.dueAt)}`}
              >
                Due
              </span>
            ) : null}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${TASK_PRIORITY_STYLE[task.priority ?? "medium"]}`}>
              {task.priority ?? "medium"}
            </span>
          </div>
        </div>
        <label className="mt-2 block text-xs text-zinc-300">
          Move to
          <select
            aria-label={`Move task "${task.title}" to status`}
            className="field mt-1 w-full rounded-md px-2 py-1 text-xs"
            value={task.status}
            disabled={updatingTaskId === String(task._id)}
            onChange={(event) => {
              const nextStatus = event.target.value as TaskStatus;
              setStatusUpdateError(null);
              setUpdatingTaskId(String(task._id));
              void (shouldSimulateStatusUpdateFailure()
                ? Promise.reject(new Error("QA simulated status update failure"))
                : updateTaskStatus({
                    taskId: task._id as never,
                    status: nextStatus,
                    actorAgentId: ownerAgentId as never,
                  }))
                .catch((error) => {
                  const message = error instanceof Error ? error.message : "Unknown status update error";
                  setStatusUpdateError(`Unable to move task: ${message}`);
                })
                .finally(() => {
                  setUpdatingTaskId(null);
                });
            }}
          >
            {COLUMNS.map((column) => (
              <option key={column.key} value={column.key}>
                {column.label}
              </option>
            ))}
            {status === "done" || task.status === "archived" ? (
              <option value="archived">Archived</option>
            ) : null}
          </select>
        </label>
      </article>
    );
  }

  return (
    <section
      className={`glass-panel flex h-full min-h-0 flex-col ${compact ? "p-2" : "p-3"} transition-colors ${isDragOver ? "ring-2 ring-sky-400/50 bg-sky-900/15" : ""}`}
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header className="sticky top-0 z-10 mb-3 flex items-center justify-between rounded-md border border-white/10 bg-black/55 px-2 py-1.5 backdrop-blur-sm">
        {status === "done" ? (
          <button
            type="button"
            onClick={() => setShowArchive((v) => !v)}
            title={showArchive ? "Hide archive" : "Show archive"}
            className="flex items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-300">{label}</h2>
            <span className={`text-[10px] text-zinc-500 transition-transform ${showArchive ? "rotate-180" : ""}`}>▾</span>
          </button>
        ) : (
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-300">{label}</h2>
        )}
        <span
          aria-live="polite"
          aria-label={
            isLoading
              ? `${label} count loading`
              : `${label} count: ${filteredTasks.length} in current filters, ${tasks.length} total`
          }
          className="rounded-full bg-sky-400/15 px-2 py-0.5 text-xs text-sky-200 ring-1 ring-sky-300/25"
        >
          {isLoading ? "..." : hasColumnScopeFilters ? `${filteredTasks.length}/${tasks.length}` : filteredTasks.length}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
        <div className={compact ? "space-y-2" : "space-y-3"}>
          {filteredTasks.map((task) => (
            <TaskCard key={String(task._id)} task={task} />
          ))}

          {isLoading ? (
            <div className="space-y-3">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : null}
          {!isLoading && filteredTasks.length === 0 ? (
            <p className="text-xs text-zinc-400">
              {hasColumnScopeFilters ? "No tasks match current global filters." : "No tasks."}
            </p>
          ) : null}
        </div>

        {status === "done" && showArchive ? (
          <div className="mt-4">
            <div className="mb-2 flex items-center gap-2">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Archive {archivedTasks.length > 0 ? `· ${archivedTasks.length}` : ""}
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>
            <div className={compact ? "space-y-2" : "space-y-3"}>
              {archivedTasks.length === 0 ? (
                <p className="text-xs text-zinc-500">No archived tasks.</p>
              ) : (
                archivedTasks.map((task) => (
                  <TaskCard key={String(task._id)} task={task} dimmed />
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>
      {statusUpdateError ? (
        <div role="alert" aria-live="assertive" className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200">
          <span>{statusUpdateError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setStatusUpdateError(null)}
            className="shrink-0 text-rose-300 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-300"
          >
            ✕
          </button>
        </div>
      ) : null}
    </section>
  );
}

// ─── Agent Files ─────────────────────────────────────────────────────────────

async function sha256Browser(content: string): Promise<string> {
  const buffer = new TextEncoder().encode(content);
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

type FileNode =
  | { type: "file"; name: string; path: string }
  | { type: "dir"; name: string; path: string; children: FileNode[] };

function buildFileTree(paths: string[]): FileNode[] {
  const root: FileNode[] = [];

  for (const filePath of paths) {
    const parts = filePath.split("/");
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      const dirPath = parts.slice(0, i + 1).join("/");

      if (isLast) {
        current.push({ type: "file", name: part, path: filePath });
      } else {
        let dir = current.find((n): n is Extract<FileNode, { type: "dir" }> => n.type === "dir" && n.name === part);
        if (!dir) {
          dir = { type: "dir", name: part, path: dirPath, children: [] };
          current.push(dir);
        }
        current = dir.children;
      }
    }
  }

  function sortNodes(nodes: FileNode[]): FileNode[] {
    return nodes
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map((n) => (n.type === "dir" ? { ...n, children: sortNodes(n.children) } : n));
  }

  return sortNodes(root);
}

function AgentFilesDrawer({ agentName, onClose }: { agentName: string; onClose: () => void }) {
  const agentKey = agentName.toLowerCase();
  const filesQuery = useQuery(api.agentFiles.listAgentFiles, { agent: agentKey });
  const upsertFile = useMutation(api.agentFiles.upsertFile);

  const files = useMemo(() => filesQuery ?? [], [filesQuery]);
  const fileMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of files) map.set(f.path, f.content);
    return map;
  }, [files]);
  const tree = useMemo(() => buildFileTree(files.map((f) => f.path)), [files]);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [isEditing, setIsEditing] = useState(false);

  const isMarkdown = selectedPath?.endsWith(".md") ?? false;

  // Auto-select first root-level file and expand all dirs on initial load
  useEffect(() => {
    if (files.length === 0) return;
    const dirs = new Set<string>();
    for (const f of files) {
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
    }
    setExpandedDirs(dirs);

    if (!selectedPath) {
      const first = files.find((f) => !f.path.includes("/")) ?? files[0];
      const content = first.content ?? "";
      setSelectedPath(first.path);
      setEditorContent(content);
      setSavedContent(content);
      setIsEditing(!first.path.endsWith(".md"));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.length]);

  function selectFile(path: string) {
    const content = fileMap.get(path) ?? "";
    setSelectedPath(path);
    setEditorContent(content);
    setSavedContent(content);
    setSaveError(null);
    setIsEditing(!path.endsWith(".md"));
  }

  const isDirty = editorContent !== savedContent;

  const handleSave = useCallback(async () => {
    if (!selectedPath || !isDirty || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const hash = await sha256Browser(editorContent);
      await upsertFile({ agent: agentKey, path: selectedPath, content: editorContent, contentHash: hash, updatedBy: "web" });
      setSavedContent(editorContent);
      if (isMarkdown) setIsEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setIsSaving(false);
    }
  }, [selectedPath, editorContent, isDirty, isSaving, upsertFile, agentKey, isMarkdown]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") { onClose(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); handleSave(); }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, handleSave]);

  function toggleDir(dirPath: string) {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  }

  function renderNode(node: FileNode, depth = 0): React.ReactNode {
    const paddingLeft = depth * 12 + 8;
    if (node.type === "file") {
      const isSelected = node.path === selectedPath;
      return (
        <button
          key={node.path}
          onClick={() => selectFile(node.path)}
          className={`flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs transition-colors ${
            isSelected ? "bg-sky-500/20 text-sky-200" : "text-zinc-400 hover:bg-slate-800/60 hover:text-zinc-200"
          }`}
          style={{ paddingLeft }}
        >
          <svg className="h-3 w-3 shrink-0 opacity-60" viewBox="0 0 16 16" fill="currentColor">
            <path d="M2 3a1 1 0 0 1 1-1h4.586a1 1 0 0 1 .707.293l.414.414A1 1 0 0 0 9.414 3H13a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3z" opacity=".4"/>
            <path d="M4 6h8v1H4zm0 2h6v1H4z"/>
          </svg>
          <span className="truncate font-mono">{node.name}</span>
        </button>
      );
    }

    const isExpanded = expandedDirs.has(node.path);
    return (
      <div key={node.path}>
        <button
          onClick={() => toggleDir(node.path)}
          className="flex w-full items-center gap-1.5 rounded py-1 pr-2 text-left text-xs text-zinc-500 transition-colors hover:bg-slate-800/40 hover:text-zinc-300"
          style={{ paddingLeft }}
        >
          <svg className="h-3 w-3 shrink-0 transition-transform" style={{ transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)" }} viewBox="0 0 16 16" fill="currentColor">
            <path d="M6 4l4 4-4 4V4z"/>
          </svg>
          <svg className="h-3 w-3 shrink-0 opacity-70" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h3.672a1 1 0 0 1 .707.293L8.293 3.5H13.5A1.5 1.5 0 0 1 15 5v7.5A1.5 1.5 0 0 1 13.5 14h-11A1.5 1.5 0 0 1 1 12.5v-9z"/>
          </svg>
          <span className="font-mono">{node.name}</span>
          <span className="ml-auto text-[10px] text-zinc-600">{node.children.length}</span>
        </button>
        {isExpanded && node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${agentName} files`}
        className="glass-panel flex h-full w-full max-w-3xl flex-col overflow-hidden rounded-r-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <svg className="h-4 w-4 text-zinc-400" viewBox="0 0 20 20" fill="currentColor">
              <path d="M2 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6z"/>
            </svg>
            <h2 className="text-sm font-semibold text-zinc-100">
              {agentName} <span className="font-normal text-zinc-500">· Files</span>
            </h2>
            {isDirty && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Unsaved changes" />
            )}
          </div>
          <button
            autoFocus
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition hover:bg-slate-700/50 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
            aria-label="Close files panel"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4.22 3.22a.75.75 0 0 0-1.06 1.06L6.94 8l-3.78 3.72a.75.75 0 1 0 1.06 1.06L8 9.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L9.06 8l3.72-3.72a.75.75 0 0 0-1.06-1.06L8 6.94 4.22 3.22z"/>
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1">
          {/* File tree */}
          <div className="flex w-52 shrink-0 flex-col overflow-y-auto border-r border-white/10 py-2">
            {filesQuery === undefined ? (
              <div className="px-3 py-2 text-xs text-zinc-500">Loading…</div>
            ) : files.length === 0 ? (
              <div className="px-3 py-2 text-xs text-zinc-500">No files synced yet.</div>
            ) : (
              tree.map((node) => renderNode(node))
            )}
          </div>

          {/* Viewer / Editor */}
          <div className="flex min-w-0 flex-1 flex-col">
            {selectedPath ? (
              <>
                {/* File path + edit toggle */}
                <div className="shrink-0 flex items-center justify-between border-b border-white/10 px-3 py-2">
                  <span className="font-mono text-[11px] text-zinc-500">{agentKey}/{selectedPath}</span>
                  <div className="flex items-center gap-2">
                    {isDirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Unsaved changes" />}
                    {isMarkdown && (
                      <button
                        onClick={() => { setIsEditing((v) => !v); setSaveError(null); }}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                          isEditing
                            ? "bg-zinc-700/60 text-zinc-300 hover:bg-zinc-700"
                            : "text-zinc-500 hover:bg-slate-700/50 hover:text-zinc-300"
                        }`}
                      >
                        {isEditing ? "Preview" : "Edit"}
                      </button>
                    )}
                  </div>
                </div>

                {/* View: rendered markdown */}
                {!isEditing && isMarkdown && (
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
                    <div className="prose prose-sm prose-invert max-w-none text-sm leading-relaxed text-zinc-200">
                      <Streamdown>{editorContent}</Streamdown>
                    </div>
                  </div>
                )}

                {/* Edit: raw textarea */}
                {isEditing && (
                  <textarea
                    className="field flex-1 resize-none rounded-none border-0 p-4 font-mono text-xs leading-relaxed focus-visible:outline-none"
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    spellCheck={false}
                    aria-label={`Edit ${selectedPath}`}
                    autoFocus
                  />
                )}

                {/* Footer — only shown in edit mode */}
                {isEditing && (
                  <>
                    {saveError && (
                      <div className="shrink-0 border-t border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                        {saveError}
                      </div>
                    )}
                    <div className="shrink-0 flex items-center justify-end gap-3 border-t border-white/10 px-3 py-2">
                      {isMarkdown && (
                        <button
                          onClick={() => { setEditorContent(savedContent); setIsEditing(false); setSaveError(null); }}
                          disabled={isSaving}
                          className="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-400 transition hover:text-zinc-200 disabled:opacity-40"
                        >
                          Cancel
                        </button>
                      )}
                      <span className="text-[11px] text-zinc-600">⌘S to save</span>
                      <button
                        onClick={handleSave}
                        disabled={!isDirty || isSaving}
                        className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isSaving ? "Saving…" : "Save"}
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-zinc-600">
                Select a file to view or edit
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function AgentRail({
  filterText,
  statusScope,
  agentScope,
}: {
  filterText: string;
  statusScope: "all" | TaskStatus;
  agentScope: string;
}) {
  const agentsQuery = useQuery(api.tasks.listAgentStatuses, {});
  const agents = useMemo(() => sortAgentsByRole((agentsQuery ?? []) as AgentRecord[]), [agentsQuery]);
  const isLoading = agentsQuery === undefined;
  const [filesAgent, setFilesAgent] = useState<string | null>(null);
  const generateAvatarUrl = useMutation(api.tasks.generateAvatarUploadUrl);
  const setAgentAvatar = useMutation(api.tasks.setAgentAvatar);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatarFor, setUploadingAvatarFor] = useState<string | null>(null);

  async function handleAvatarUpload(agentId: string, file: File) {
    setUploadingAvatarFor(agentId);
    try {
      const uploadUrl = await generateAvatarUrl();
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) throw new Error("Upload failed");
      const { storageId } = await res.json();
      await setAgentAvatar({ agentId: agentId as Id<"agents">, storageId });
    } catch (err) {
      console.error("Avatar upload failed:", err);
    }
    setUploadingAvatarFor(null);
  }
  const normalizedFilter = filterText.trim().toLowerCase();
  const filteredAgents = useMemo(() => {
    let scoped = agents;

    if (statusScope !== "all") {
      scoped = scoped.filter((agent) => agent.currentTaskStatus === statusScope);
    }

    if (agentScope !== "all") {
      scoped = scoped.filter((agent) => agent.name.toLowerCase() === agentScope.toLowerCase());
    }

    if (normalizedFilter) {
      scoped = scoped.filter((agent) => {
        const name = agent.name.toLowerCase();
        const role = agent.role.toLowerCase();
        const currentTask = (agent.currentTaskTitle ?? "").toLowerCase();
        return (
          name.includes(normalizedFilter) ||
          role.includes(normalizedFilter) ||
          currentTask.includes(normalizedFilter)
        );
      });
    }

    return [...scoped].sort((a, b) => {
      const aIsMainOperator = a.role?.toLowerCase() === "owner";
      const bIsMainOperator = b.role?.toLowerCase() === "owner";

      if (aIsMainOperator && !bIsMainOperator) return -1;
      if (!aIsMainOperator && bIsMainOperator) return 1;
      return 0;
    });
  }, [agents, normalizedFilter, statusScope, agentScope]);

  const hasGlobalScopeFilters =
    statusScope !== "all" || agentScope !== "all" || filterText.trim().length > 0;

  return (
    <>
    {filesAgent && <AgentFilesDrawer agentName={filesAgent} onClose={() => setFilesAgent(null)} />}
    <aside className="glass-panel flex h-full min-h-0 flex-col p-4">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && uploadingAvatarFor) {
            void handleAvatarUpload(uploadingAvatarFor, file);
          }
          e.target.value = "";
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-300">Agents</h2>
        <span
          aria-live="polite"
          aria-label={
            isLoading
              ? "Agent count loading"
              : `${filteredAgents.length} agents in current filters, ${agents.length} total agents`
          }
          className="rounded-full bg-sky-400/15 px-2 py-0.5 text-xs text-sky-200 ring-1 ring-sky-300/25"
        >
          {isLoading ? "…" : `${filteredAgents.length}/${agents.length}`}
        </span>
      </div>
      <ul className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
        {filteredAgents.map((agent) => {
          const state = deriveAgentState(agent);
          const meta = AGENT_STATE_META[state];
          const context = agentStateContext(agent, state);
          return (
            <li
              key={String(agent._id)}
              className="glass-card rounded-lg p-3 text-sm transition duration-200 motion-reduce:transition-none hover:border-sky-300/30 hover:bg-slate-900/70"
            >
              {/* Name row: avatar + presence dot + name + derived state badge */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUploadingAvatarFor(String(agent._id));
                      avatarInputRef.current?.click();
                    }}
                    title="Change avatar"
                    className="relative shrink-0"
                  >
                    {agent.avatarUrl ? (
                      <img
                        src={agent.avatarUrl}
                        alt={`${agent.name} avatar`}
                        className="h-7 w-7 rounded-full object-cover ring-1 ring-white/10"
                      />
                    ) : (
                      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-zinc-400 ring-1 ring-white/10">
                        {agent.name.charAt(0)}
                      </div>
                    )}
                    {uploadingAvatarFor === String(agent._id) && (
                      <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/60">
                        <span className="h-3 w-3 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                      </div>
                    )}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-[#0a0e1a] ${AGENT_STATUS_DOT[agent.status]}`}
                    />
                  </button>
                  <p className="truncate font-semibold text-zinc-100">{agent.name}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                  {meta.label}
                </span>
              </div>
              {/* Role */}
              <p className="mt-1 text-[11px] uppercase tracking-wide text-zinc-500">{agent.role}</p>
              {/* Context line */}
              <p className={`mt-1.5 text-xs ${state === "Offline" && agent.status !== "offline" ? "text-zinc-400" : "text-zinc-300"}`}>
                {context}
              </p>
              {/* Last seen + files button row */}
              <div className="mt-1 flex items-center justify-between">
                {!(state === "Offline" && agent.status !== "offline") ? (
                  <p className="text-[11px] tabular-nums text-zinc-500">
                    Last seen: {formatRelativeTime(agent.lastSeenAt)}
                  </p>
                ) : <span />}
                <button
                  onClick={() => setFilesAgent(agent.name)}
                  className="rounded p-1 text-zinc-600 transition hover:bg-slate-700/60 hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
                  title={`Browse ${agent.name} files`}
                  aria-label={`Browse ${agent.name} files`}
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                    <path d="M2 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6z"/>
                  </svg>
                </button>
              </div>
            </li>
          );
        })}
        {isLoading ? (
          <li>
            <SkeletonCard />
          </li>
        ) : null}
        {!isLoading && filteredAgents.length === 0 ? (
          <li className="text-xs text-zinc-400">
            {hasGlobalScopeFilters ? "No agents match current global filters." : "No agents reporting yet."}
          </li>
        ) : null}
      </ul>
    </aside>
    </>
  );
}

function ActivityFeed({
  filterText,
  statusScope,
  actionTypeScope,
  agentScope,
  embedded = false,
  onTaskClick,
}: {
  filterText: string;
  statusScope: "all" | TaskStatus;
  actionTypeScope: ActionTypeScope;
  agentScope: string;
  embedded?: boolean;
  onTaskClick?: (taskId: string) => void;
}) {
  const activitiesQuery = useQuery(api.tasks.listActivities, { limit: 30 });
  const activities = useMemo(() => ((activitiesQuery ?? []) as ActivityRecord[]), [activitiesQuery]);
  const isLoading = activitiesQuery === undefined;
  const normalizedFilter = filterText.trim().toLowerCase();
  const filteredActivities = useMemo(() => {
    let scoped = activities;

    if (statusScope !== "all") {
      const statusNeedle = statusScope.replaceAll("_", " ");
      scoped = scoped.filter((activity) => activity.text.toLowerCase().includes(statusNeedle));
    }

    if (actionTypeScope === "status") {
      scoped = scoped.filter((activity) => activity.type === "task_status_updated");
    } else if (actionTypeScope === "comment") {
      scoped = scoped.filter((activity) => activity.type === "task_message_added");
    } else if (actionTypeScope === "document") {
      scoped = scoped.filter((activity) => activity.type.includes("document"));
    } else if (actionTypeScope === "created") {
      scoped = scoped.filter((activity) => activity.type === "task_created");
    } else if (actionTypeScope === "mention") {
      scoped = [];
    }

    if (agentScope !== "all") {
      scoped = scoped.filter((activity) => (activity.actorAgentName ?? "").toLowerCase() === agentScope.toLowerCase());
    }

    if (!normalizedFilter) {
      return scoped;
    }

    return scoped.filter((activity) => activity.text.toLowerCase().includes(normalizedFilter));
  }, [activities, normalizedFilter, statusScope, actionTypeScope, agentScope]);

  const hasGlobalScopeFilters =
    statusScope !== "all" || actionTypeScope !== "all" || agentScope !== "all" || filterText.trim().length > 0;

  return (
    <aside className={embedded ? "flex min-h-0 flex-1 flex-col" : "glass-panel flex h-full min-h-0 flex-col p-4"}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-300">Activity</h2>
        <span
          aria-live="polite"
          aria-label={
            isLoading
              ? "Activity count loading"
              : `${filteredActivities.length} activities in current filters, ${activities.length} total`
          }
          className="rounded-full bg-sky-400/15 px-2 py-0.5 text-xs text-sky-200 ring-1 ring-sky-300/25"
        >
          {isLoading ? "…" : hasGlobalScopeFilters ? `${filteredActivities.length}/${activities.length}` : filteredActivities.length}
        </span>
      </div>
      <ul className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
        {filteredActivities.map((activity) => (
          <li key={String(activity._id)} className="border-b border-white/8 pb-2 text-sm transition-colors motion-reduce:transition-none hover:border-sky-300/25">
            {activity.taskId && onTaskClick ? (
              <button
                type="button"
                onClick={() => onTaskClick(activity.taskId!)}
                className="w-full text-left"
              >
                <p className="text-zinc-100 hover:text-sky-200">{activity.text}</p>
                <p className="text-xs tabular-nums text-zinc-400">
                  {activity.actorAgentName ? <><span className="font-medium text-zinc-300">{activity.actorAgentName}</span>{" · "}</> : null}
                  {formatRelativeTime(activity.createdAt)}
                </p>
              </button>
            ) : (
              <>
                <p className="text-zinc-100">{activity.text}</p>
                <p className="text-xs tabular-nums text-zinc-400">
                  {activity.actorAgentName ? <><span className="font-medium text-zinc-300">{activity.actorAgentName}</span>{" · "}</> : null}
                  {formatRelativeTime(activity.createdAt)}
                </p>
              </>
            )}
          </li>
        ))}
        {isLoading ? (
          <li>
            <SkeletonCard />
          </li>
        ) : null}
        {!isLoading && filteredActivities.length === 0 ? (
          <li className="text-xs text-zinc-400">
            {hasGlobalScopeFilters ? "No activity matches current global filters." : "No recent activity."}
          </li>
        ) : null}
      </ul>
    </aside>
  );
}

const DOC_EXTENSIONS = new Set([".md", ".pdf", ".txt", ".docx", ".doc", ".csv", ".json", ".yaml", ".yml", ".xml", ".html", ".htm"]);

function getDocExtension(url: string): string | null {
  try {
    const pathname = new URL(url).pathname;
    const dot = pathname.lastIndexOf(".");
    if (dot === -1) return null;
    return pathname.slice(dot).toLowerCase();
  } catch {
    const dot = url.lastIndexOf(".");
    if (dot === -1) return null;
    return url.slice(dot).split("?")[0].toLowerCase();
  }
}

function DocViewerDialog({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const ext = getDocExtension(url);
  const [mdContent, setMdContent] = useState<string | null>(null);
  const [mdError, setMdError] = useState(false);

  useEffect(() => {
    if (ext === ".md" || ext === ".txt") {
      fetch(url)
        .then((r) => r.text())
        .then((t) => setMdContent(t))
        .catch(() => setMdError(true));
    }
  }, [url, ext]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isPdf = ext === ".pdf";
  const isText = ext === ".md" || ext === ".txt";
  const isSupported = isPdf || isText;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="glass-panel flex w-full max-w-3xl flex-col overflow-hidden rounded-xl" style={{ maxHeight: "85vh" }}>
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <p className="min-w-0 truncate text-sm font-medium text-zinc-200">{title}</p>
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="rounded px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 transition"
            >
              Open ↗
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 transition"
              aria-label="Close document viewer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-auto">
          {isPdf ? (
            <iframe src={url} className="h-full w-full" style={{ minHeight: "60vh" }} title={title} />
          ) : isText ? (
            mdError ? (
              <div className="p-6 text-sm text-rose-400">Failed to load file content.</div>
            ) : mdContent === null ? (
              <div className="p-6 text-sm text-zinc-500">Loading…</div>
            ) : (
              <div className="p-5 text-sm text-zinc-100">
                <Streamdown>{mdContent}</Streamdown>
              </div>
            )
          ) : (
            <div className="flex flex-col items-center gap-3 p-8 text-sm text-zinc-400">
              <p>Preview not available for this file type.</p>
              <a
                href={url}
                download
                className="rounded-lg bg-sky-500/20 px-4 py-2 text-sky-200 ring-1 ring-sky-400/30 hover:bg-sky-500/30 transition"
              >
                Download file
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TaskDetailDrawer({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const taskQuery = useQuery(api.tasks.getTaskById, { taskId: taskId as never });
  const task = taskQuery as TaskRecord | null | undefined;
  const isTaskLoading = taskQuery === undefined;
  const messagesQuery = useQuery(api.tasks.listTaskMessages, { taskId: taskId as never, limit: 30 });
  const messages = (messagesQuery ?? []) as MessageRecord[];
  const isMessagesLoading = messagesQuery === undefined;
  const addTaskMessage = useMutation(api.tasks.addTaskMessage);
  const updateTaskDetails = useMutation(api.tasks.updateTaskDetails);
  const agentsQuery = useQuery(api.tasks.listAgentStatuses, {});
  const agents = (agentsQuery ?? []) as AgentRecord[];
  const agentAvatarMap = useMemo(
    () => new Map(agents.filter((a) => a.avatarUrl).map((a) => [a.name, a.avatarUrl as string])),
    [agents]
  );
  const documentsQuery = useQuery(api.tasks.listTaskDocuments, { taskId: taskId as never, limit: 20 });
  const documents = (documentsQuery ?? []) as DocumentRecord[];
  const isDocumentsLoading = documentsQuery === undefined;
  const addTaskDocument = useMutation(api.tasks.addTaskDocument);
  const generateDocumentUploadUrl = useMutation(api.tasks.generateDocumentUploadUrl);
  const attachUploadedDocument = useMutation(api.tasks.attachUploadedDocument);
  const [comment, setComment] = useState("");
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [isUploadingDocument, setIsUploadingDocument] = useState(false);
  const [documentUploadError, setDocumentUploadError] = useState<string | null>(null);
  const [isSavingDetails, setIsSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionInput, setDescriptionInput] = useState("");
  const [editingCriteria, setEditingCriteria] = useState(false);
  const [criteriaInput, setCriteriaInput] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionSearch, setMentionSearch] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [enterToPost, setEnterToPost] = useState(() => {
    try { return window.localStorage.getItem("missiondeck:enterToPost") !== "false"; } catch { return true; }
  });
  const [docViewer, setDocViewer] = useState<{ url: string; title: string } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleDocLinkClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const anchor = target.closest("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    const ext = getDocExtension(href);
    if (ext && DOC_EXTENSIONS.has(ext)) {
      e.preventDefault();
      e.stopPropagation();
      setDocViewer({ url: href, title: anchor.textContent?.trim() || href });
    }
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  async function onSubmitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = comment.trim();
    if (!body) {
      return;
    }

    setCommentError(null);
    setIsPostingComment(true);
    try {
      if (shouldSimulatePostCommentFailure()) {
        throw new Error("QA simulated post-comment failure");
      }

      const ownerAgent = agents.find((a) => a.role === "Owner");
      await addTaskMessage({ taskId: taskId as never, body, senderAgentId: ownerAgent?._id as never });
      wakeLocalMentions(body);
      setComment("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown comment error";
      setCommentError(`Unable to post comment: ${message}`);
    } finally {
      setIsPostingComment(false);
    }
  }

  async function onSubmitDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = documentTitle.trim();
    if (!title) {
      return;
    }

    setDocumentUploadError(null);

    if (!documentFile) {
      await addTaskDocument({
        taskId: taskId as never,
        title,
        contentType: "text/plain",
      });
      setDocumentTitle("");
      return;
    }

    setIsUploadingDocument(true);
    try {
      if (shouldSimulateDocumentUploadFailure()) {
        throw new Error("QA simulated document upload failure");
      }

      const uploadUrl = await generateDocumentUploadUrl({});
      const result = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "Content-Type": documentFile.type || "application/octet-stream",
        },
        body: documentFile,
      });

      if (!result.ok) {
        throw new Error("Upload failed");
      }

      const payload = (await result.json()) as { storageId: string };

      await attachUploadedDocument({
        taskId: taskId as never,
        title,
        storageId: payload.storageId as never,
        contentType: documentFile.type || undefined,
        sizeBytes: documentFile.size,
      });

      setDocumentTitle("");
      setDocumentFile(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown upload error";
      setDocumentUploadError(`Upload failed: ${message}. Please try again.`);
    } finally {
      setIsUploadingDocument(false);
    }
  }

  async function onSaveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);
    const nextAssigneeId = String(form.get("assigneeId") ?? "");
    const nextPriority = String(form.get("priority") ?? "medium") as "low" | "medium" | "high";
    const nextDueAt = String(form.get("dueAt") ?? "");

    setDetailsError(null);
    setIsSavingDetails(true);
    try {
      if (shouldSimulateSaveDetailsFailure()) {
        throw new Error("QA simulated save-details failure");
      }

      await updateTaskDetails({
        taskId: taskId as never,
        assigneeId: nextAssigneeId ? (nextAssigneeId as never) : null,
        priority: nextPriority,
        dueAt: nextDueAt ? new Date(nextDueAt).getTime() : null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown task details error";
      setDetailsError(`Unable to save task settings: ${message}`);
    } finally {
      setIsSavingDetails(false);
    }
  }

  async function onSaveDescription() {
    try {
      await updateTaskDetails({
        taskId: taskId as never,
        description: descriptionInput.trim() || null,
      });
      setEditingDescription(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      setDetailsError(`Unable to save description: ${message}`);
    }
  }

  async function onSaveCriteria() {
    try {
      await updateTaskDetails({
        taskId: taskId as never,
        acceptanceCriteria: criteriaInput.trim() || null,
      });
      setEditingCriteria(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      setDetailsError(`Unable to save acceptance criteria: ${message}`);
    }
  }

  function onPanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") {
      return;
    }

    const container = panelRef.current;
    if (!container) {
      return;
    }

    const focusable = container.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );

    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
      return;
    }

    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function getMentionContext(text: string, cursorPos: number): { query: string; start: number } | null {
    const before = text.slice(0, cursorPos);
    const match = before.match(/@([a-zA-Z0-9_-]*)$/);
    if (!match) return null;
    return { query: match[1], start: cursorPos - match[0].length };
  }

  const mentionMatches = agents.filter((a) => a.name.toLowerCase().startsWith(mentionSearch.toLowerCase()));

  function insertMention(agentName: string) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const cursor = textarea.selectionStart ?? comment.length;
    const ctx = getMentionContext(comment, cursor);
    if (!ctx) {
      setMentionOpen(false);
      return;
    }
    const before = comment.slice(0, ctx.start);
    const after = comment.slice(cursor);
    const newVal = `${before}@${agentName} ${after}`;
    setComment(newVal);
    setMentionOpen(false);
    setTimeout(() => {
      textarea.focus();
      const newPos = ctx.start + agentName.length + 2;
      textarea.setSelectionRange(newPos, newPos);
    }, 0);
  }

  if (isTaskLoading) {
    return (
      <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]">
        <div className="glass-panel h-full w-full max-w-xl overflow-y-auto p-5">
          <div className="space-y-3">
            <SkeletonLine widthClass="w-1/3" />
            <SkeletonLine widthClass="w-2/3" />
            <SkeletonCard />
          </div>
        </div>
      </div>
    );
  }

  if (!task) {
    return (
      <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]">
        <div className="glass-panel h-full w-full max-w-xl overflow-y-auto p-5">
          <p className="text-sm text-zinc-300">Task no longer exists.</p>
          <button type="button" className="mt-3 text-sm text-sky-200 hover:text-sky-100" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const statusPillStyle: Record<TaskStatus, string> = {
    inbox: "bg-zinc-500/25 text-zinc-200 ring-1 ring-zinc-400/30",
    assigned: "bg-violet-500/20 text-violet-100 ring-1 ring-violet-300/30",
    in_progress: "bg-sky-500/20 text-sky-100 ring-1 ring-sky-300/30",
    review: "bg-amber-500/20 text-amber-100 ring-1 ring-amber-300/30",
    done: "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-300/30",
    archived: "bg-zinc-600/25 text-zinc-400 ring-1 ring-zinc-500/30",
  };

  return (
    <>
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[1px]" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-detail-title"
        className="glass-panel flex h-full w-full max-w-2xl flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onPanelKeyDown}
      >
        {/* ── Jira-style header ── */}
        <div className="shrink-0 border-b border-white/10 px-5 pb-4 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Task</p>
              <h2
                id="task-detail-title"
                className="mt-1 text-xl font-semibold leading-snug text-zinc-100"
              >
                {task.title}
              </h2>
            </div>
            <button
              type="button"
              autoFocus
              aria-label="Close task detail"
              className="shrink-0 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          {/* Compact meta row */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2.5 py-0.5 font-medium ${statusPillStyle[task.status]}`}>
              {task.status.replace("_", " ")}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 font-medium ${TASK_PRIORITY_STYLE[task.priority ?? "medium"]}`}>
              {task.priority ?? "medium"}
            </span>
            {task.assigneeName ? (
              <span className="flex items-center gap-1 text-zinc-400">
                {agentAvatarMap.get(task.assigneeName) ? (
                  <img
                    src={agentAvatarMap.get(task.assigneeName)!}
                    alt=""
                    className="h-4 w-4 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-sky-400/20 text-[9px] font-bold uppercase text-sky-100 ring-1 ring-sky-300/30">
                    {task.assigneeName.slice(0, 1)}
                  </span>
                )}
                {task.assigneeName}
              </span>
            ) : (
              <span className="text-zinc-500">Unassigned</span>
            )}
            {task.dueAt ? (
              <span className="text-zinc-400">Due {formatRelativeTime(task.dueAt)}</span>
            ) : null}
            <span className="ml-auto text-zinc-600">Updated {formatRelativeTime(task.updatedAt ?? 0)}</span>
          </div>
        </div>

        {/* ── Scrollable body ── */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">

          {/* Description */}
          <section className="mb-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Description</h3>
              {!editingDescription ? (
                <button
                  type="button"
                  onClick={() => {
                    setDescriptionInput(task.description ?? "");
                    setEditingDescription(true);
                  }}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  {task.description ? "Edit" : "+ Add"}
                </button>
              ) : null}
            </div>
            {editingDescription ? (
              <div className="space-y-2">
                <textarea
                  value={descriptionInput}
                  onChange={(e) => setDescriptionInput(e.target.value)}
                  rows={5}
                  className="field w-full rounded-lg px-3 py-2 text-sm"
                  placeholder="Describe the task…"
                  autoFocus
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void onSaveDescription()}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDescription(false)}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : task.description ? (
              <div className="prose prose-sm prose-invert max-w-none rounded-xl border border-white/8 bg-white/3 px-4 py-3 text-sm leading-relaxed text-zinc-200">
                <Streamdown>{task.description}</Streamdown>
              </div>
            ) : null}
          </section>

          {/* Acceptance Criteria */}
          <section className="mb-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-400/80">
                Acceptance Criteria
              </h3>
              {!editingCriteria ? (
                <button
                  type="button"
                  onClick={() => {
                    setCriteriaInput(task.acceptanceCriteria ?? "");
                    setEditingCriteria(true);
                  }}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  {task.acceptanceCriteria ? "Edit" : "+ Add"}
                </button>
              ) : null}
            </div>
            {editingCriteria ? (
              <div className="space-y-2">
                <textarea
                  value={criteriaInput}
                  onChange={(e) => setCriteriaInput(e.target.value)}
                  rows={4}
                  className="field w-full rounded-lg px-3 py-2 text-sm"
                  placeholder="Define done: list measurable conditions that must be met…"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void onSaveCriteria()}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCriteria(false)}
                    className="rounded-lg bg-zinc-700/60 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : task.acceptanceCriteria ? (
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/8 px-4 py-3 text-sm text-zinc-200">
                <Streamdown>{task.acceptanceCriteria}</Streamdown>
              </div>
            ) : (
              <p className="text-xs text-zinc-600 italic">No acceptance criteria defined yet.</p>
            )}
          </section>

          {/* Task settings — compact inline form */}
          <section className="mb-5">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Settings</h3>
            <form className="grid grid-cols-2 gap-2 sm:grid-cols-4" onSubmit={onSaveDetails}>
              <label className="col-span-2 text-[10px] font-medium uppercase tracking-[0.1em] text-zinc-500 sm:col-span-1">
                Assignee
                <select
                  name="assigneeId"
                  defaultValue={task.assigneeId ? String(task.assigneeId) : ""}
                  className="field mt-1 w-full rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="">Unassigned</option>
                  {agents.map((agent) => (
                    <option key={String(agent._id)} value={String(agent._id)}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] font-medium uppercase tracking-[0.1em] text-zinc-500">
                Priority
                <select
                  name="priority"
                  defaultValue={task.priority ?? "medium"}
                  className="field mt-1 w-full rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
              <label className="text-[10px] font-medium uppercase tracking-[0.1em] text-zinc-500">
                Due
                <input
                  name="dueAt"
                  type="datetime-local"
                  defaultValue={task.dueAt ? new Date(task.dueAt).toISOString().slice(0, 16) : ""}
                  className="field mt-1 w-full rounded-lg px-2 py-1.5 text-xs"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isSavingDetails}
                  className="w-full rounded-lg bg-sky-500/80 px-2 py-1.5 text-xs font-medium text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:bg-zinc-600"
                >
                  {isSavingDetails ? "…" : "Save"}
                </button>
              </div>
            </form>
            {detailsError ? (
              <p role="alert" aria-live="assertive" className="mt-2 text-xs text-rose-200">
                {detailsError}
              </p>
            ) : null}
          </section>

          {/* Documents */}
          <section className="mb-5">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Documents</h3>
            <form className="flex gap-2" onSubmit={onSubmitDocument}>
              <input
                value={documentTitle}
                onChange={(event) => setDocumentTitle(event.target.value)}
                className="field min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                placeholder="Document title"
              />
              <input
                type="file"
                onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                className="field w-32 rounded-lg px-2 py-1.5 text-[10px]"
              />
              <button
                type="submit"
                disabled={isUploadingDocument}
                className="shrink-0 rounded-lg bg-sky-500/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:bg-zinc-600"
              >
                {isUploadingDocument ? "…" : "Add"}
              </button>
            </form>
            {documentUploadError ? (
              <div role="alert" aria-live="assertive" className="mt-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <p>{documentUploadError}</p>
                <p className="mt-1 text-rose-100/80">Tip: keep the file selected and click Add to retry.</p>
              </div>
            ) : null}
            {documents.length > 0 || isDocumentsLoading ? (
              <ul className="mt-2 space-y-1.5">
                {documents.map((document) => (
                  <li key={String(document._id)} className="flex items-center justify-between gap-2 rounded-lg border border-white/8 px-3 py-2 text-xs">
                    {document.url ? (
                      <a className="min-w-0 truncate text-sky-300 underline-offset-2 hover:underline" href={document.url} target="_blank" rel="noreferrer">
                        {document.title}
                      </a>
                    ) : (
                      <span className="min-w-0 truncate text-zinc-200">{document.title}</span>
                    )}
                    <div className="flex shrink-0 items-center gap-2">
                      {document.url && getDocExtension(document.url) && DOC_EXTENSIONS.has(getDocExtension(document.url)!) ? (
                        <button
                          type="button"
                          onClick={() => setDocViewer({ url: document.url!, title: document.title })}
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium text-sky-300 ring-1 ring-sky-400/30 hover:bg-sky-500/15 transition"
                        >
                          View
                        </button>
                      ) : null}
                      <span className="text-zinc-500">{formatRelativeTime(document.updatedAt)}</span>
                    </div>
                  </li>
                ))}
                {isDocumentsLoading ? <li className="text-xs text-zinc-500">Loading…</li> : null}
              </ul>
            ) : !isDocumentsLoading ? (
              <p className="mt-1 text-xs text-zinc-600 italic">No documents yet.</p>
            ) : null}
          </section>

          {/* Activity / Comments timeline */}
          <section>
            <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Activity</h3>

            {/* Comment composer */}
            <form className="mb-4 flex gap-2" onSubmit={onSubmitComment}>
              <div className="relative min-w-0 flex-1">
                <textarea
                  ref={textareaRef}
                  value={comment}
                  onChange={(event) => {
                    const val = event.target.value;
                    setComment(val);
                    const cursor = event.target.selectionStart ?? val.length;
                    const ctx = getMentionContext(val, cursor);
                    if (ctx !== null) {
                      setMentionSearch(ctx.query);
                      setMentionOpen(true);
                      setMentionIndex(0);
                    } else {
                      setMentionOpen(false);
                    }
                  }}
                  rows={2}
                  className="field w-full resize-none rounded-lg px-3 py-2 text-sm"
                  placeholder={enterToPost ? "Leave a comment… (↵ to post, Shift+↵ for newline)" : "Leave a comment… (Cmd+↵ to post, @ to mention)"}
                  onKeyDown={(e) => {
                    if (mentionOpen && mentionMatches.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setMentionIndex((i) => (i + 1) % mentionMatches.length);
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setMentionIndex((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const safeIndex = Math.min(mentionIndex, mentionMatches.length - 1);
                        insertMention(mentionMatches[safeIndex].name);
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setMentionOpen(false);
                        return;
                      }
                    }
                    if (e.key === "Enter") {
                      if (enterToPost && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      } else if (e.metaKey || e.ctrlKey) {
                        e.currentTarget.form?.requestSubmit();
                      }
                    }
                  }}
                />
                {mentionOpen && mentionMatches.length > 0 && (
                  <ul className="absolute bottom-full left-0 z-50 mb-1 w-52 rounded-lg border border-white/10 bg-zinc-800 py-1 shadow-xl">
                    {mentionMatches.map((agent, i) => (
                      <li
                        key={String(agent._id)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          insertMention(agent.name);
                        }}
                        className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${
                          i === mentionIndex ? "bg-sky-500/20 text-sky-200" : "text-zinc-200 hover:bg-white/5"
                        }`}
                      >
                        <span className="font-medium">@{agent.name}</span>
                        <span className="truncate text-xs text-zinc-500">{agent.role}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex flex-col items-end justify-end gap-1.5">
                <button
                  type="button"
                  title={enterToPost ? "Enter posts (click to switch to Shift+Enter)" : "Enter adds newline (click to switch to Enter posts)"}
                  onClick={() => {
                    const next = !enterToPost;
                    setEnterToPost(next);
                    try { window.localStorage.setItem("missiondeck:enterToPost", String(next)); } catch {}
                  }}
                  className="rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-400 ring-1 ring-white/10 transition hover:text-zinc-200 hover:ring-white/25"
                >
                  {enterToPost ? "↵ post" : "↵ line"}
                </button>
                <button
                  type="submit"
                  disabled={isPostingComment || !comment.trim()}
                  className="rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:bg-zinc-600"
                >
                  {isPostingComment ? "…" : "Post"}
                </button>
              </div>
            </form>
            {commentError ? (
              <p role="alert" aria-live="assertive" className="mb-3 text-xs text-rose-200">
                {commentError}
              </p>
            ) : null}

            {/* Timeline */}
            <ul className="relative space-y-0">
              {/* Vertical line */}
              {messages.length > 0 ? (
                <div className="absolute left-[11px] top-2 h-[calc(100%-16px)] w-px bg-white/10" aria-hidden="true" />
              ) : null}
              {messages.map((message) => {
                const senderAvatar = message.senderName ? agentAvatarMap.get(message.senderName) : null;
                return (
                <li key={String(message._id)} className="relative flex gap-3 pb-4">
                  {/* Timeline dot — avatar if available, else initials */}
                  {senderAvatar ? (
                    <img
                      src={senderAvatar}
                      alt={message.senderName ?? ""}
                      className="relative z-10 mt-1 h-6 w-6 shrink-0 rounded-full object-cover ring-1 ring-white/20"
                    />
                  ) : (
                  <div className="relative z-10 mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[10px] font-bold text-sky-200 ring-1 ring-sky-400/25">
                    {message.senderName ? message.senderName[0].toUpperCase() : "◎"}
                  </div>
                  )}
                  <div className="min-w-0 flex-1 rounded-xl border border-white/8 bg-white/3 px-3 py-2.5">
                    <p className="mb-1 text-[11px] text-zinc-400">
                      {message.senderName ? (
                        <><span className="font-medium text-zinc-300">{message.senderName}</span>{" · "}</>
                      ) : null}
                      {formatRelativeTime(message.createdAt)}
                    </p>
                    <div className="text-sm text-zinc-100" onClickCapture={handleDocLinkClick}>
                      <Streamdown>{message.body}</Streamdown>
                    </div>
                  </div>
                </li>
              );
              })}
              {isMessagesLoading ? (
                <li className="relative flex gap-3 pb-4">
                  <div className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-zinc-700" />
                  <div className="flex-1"><SkeletonCard /></div>
                </li>
              ) : null}
              {!isMessagesLoading && messages.length === 0 ? (
                <li className="text-xs text-zinc-600 italic">No comments yet.</li>
              ) : null}
            </ul>
          </section>
        </div>
      </div>
    </div>
    {docViewer ? (
      <DocViewerDialog
        url={docViewer.url}
        title={docViewer.title}
        onClose={() => setDocViewer(null)}
      />
    ) : null}
    </>
  );
}

function CreateTaskDialog({
  isOpen,
  onClose,
  title,
  description,
  status,
  onTitleChange,
  onDescriptionChange,
  onStatusChange,
  onSubmit,
  canSubmit,
  isCreatingTask,
  createTaskError,
  attachFiles,
  onAttachFilesChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description: string;
  status: TaskStatus;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onStatusChange: (value: TaskStatus) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  canSubmit: boolean;
  isCreatingTask: boolean;
  createTaskError: string | null;
  attachFiles: File[];
  onAttachFilesChange: (files: File[]) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  function onPanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") {
      return;
    }

    const container = panelRef.current;
    if (!container) {
      return;
    }

    const focusable = container.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );

    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
      return;
    }

    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files) return;
    onAttachFilesChange([...attachFiles, ...Array.from(files)]);
    event.target.value = "";
  }

  function removeFile(index: number) {
    onAttachFilesChange(attachFiles.filter((_, i) => i !== index));
  }

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[1px]" onClick={onClose}>
      <div
        id="create-task-dialog"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-task-title"
        aria-describedby="create-task-hint"
        className="glass-panel w-full max-w-2xl p-6"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onPanelKeyDown}
      >
        {/* Header */}
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">Create Task</p>
            <h2 id="create-task-title" className="mt-0.5 text-lg font-semibold text-zinc-100">New mission task</h2>
          </div>
          <button
            type="button"
            aria-label="Close create task dialog"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-zinc-400 hover:bg-zinc-800/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
          >
            ✕
          </button>
        </div>

        <p id="create-task-hint" className="sr-only">Press Esc to close this dialog.</p>

        <form aria-busy={isCreatingTask} className="flex flex-col gap-4" onSubmit={onSubmit}>
          {/* Title */}
          <div>
            <label htmlFor="ctd-title" className="mb-1.5 block text-xs font-medium text-zinc-400">
              Title <span aria-hidden="true" className="text-rose-400">*</span>
            </label>
            <input
              id="ctd-title"
              autoFocus
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              className="field w-full rounded-lg px-3 py-2.5 text-sm"
              placeholder="What needs to be done?"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="ctd-description" className="mb-1.5 block text-xs font-medium text-zinc-400">
              Description
            </label>
            <textarea
              id="ctd-description"
              value={description}
              onChange={(event) => onDescriptionChange(event.target.value)}
              className="field w-full resize-y rounded-lg px-3 py-2.5 text-sm"
              placeholder="Add context, acceptance criteria, or notes…"
              rows={5}
            />
          </div>

          {/* Status */}
          <div>
            <label htmlFor="ctd-status" className="mb-1.5 block text-xs font-medium text-zinc-400">
              Initial Status
            </label>
            <select
              id="ctd-status"
              value={status}
              onChange={(event) => onStatusChange(event.target.value as TaskStatus)}
              className="field w-full rounded-lg px-3 py-2.5 text-sm"
            >
              {COLUMNS.map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
            </select>
          </div>

          {/* File attachments */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-400">Attachments</p>
            {attachFiles.length > 0 ? (
              <ul className="mb-2 space-y-1">
                {attachFiles.map((file, i) => (
                  <li key={i} className="flex items-center gap-2 rounded-lg border border-white/8 px-3 py-1.5 text-xs">
                    <span className="min-w-0 flex-1 truncate text-zinc-200">{file.name}</span>
                    <span className="shrink-0 text-zinc-500">{(file.size / 1024).toFixed(1)} KB</span>
                    <button
                      type="button"
                      onClick={() => removeFile(i)}
                      className="shrink-0 text-zinc-500 hover:text-rose-400 focus-visible:outline-none"
                      aria-label={`Remove ${file.name}`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <input
              type="file"
              multiple
              onChange={onFileInputChange}
              className="hidden"
              id="ctd-file-input"
            />
            <label
              htmlFor="ctd-file-input"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-zinc-600 px-3 py-1.5 text-xs text-zinc-400 hover:border-zinc-400 hover:text-zinc-200"
            >
              + Attach files
            </label>
          </div>

          {createTaskError ? (
            <div role="alert" aria-live="assertive" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {createTaskError}
            </div>
          ) : null}

          {/* Footer */}
          <div className="flex justify-end gap-2 border-t border-white/8 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit || isCreatingTask}
              className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 disabled:cursor-not-allowed disabled:bg-zinc-600"
            >
              {isCreatingTask ? "Creating…" : "Create Task"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function MobileKpiStrip() {
  const inbox = useQuery(api.tasks.listTasksByStatus, { status: "inbox" });
  const assigned = useQuery(api.tasks.listTasksByStatus, { status: "assigned" });
  const inProgress = useQuery(api.tasks.listTasksByStatus, { status: "in_progress" });
  const review = useQuery(api.tasks.listTasksByStatus, { status: "review" });
  const done = useQuery(api.tasks.listTasksByStatus, { status: "done" });

  const counts = [
    { label: "Inbox", value: inbox?.length, color: "text-zinc-200" },
    { label: "Assigned", value: assigned?.length, color: "text-violet-200" },
    { label: "In Progress", value: inProgress?.length, color: "text-sky-200" },
    { label: "Review", value: review?.length, color: "text-amber-200" },
    { label: "Done", value: done?.length, color: "text-emerald-200" },
  ];

  return (
    <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      {counts.map(({ label, value, color }) => (
        <div
          key={label}
          className="glass-card flex shrink-0 flex-col items-center rounded-xl px-3 py-2 text-center"
        >
          <span className={`text-xl font-bold tabular-nums leading-none ${color}`}>
            {value === undefined ? "·" : value}
          </span>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-zinc-400">
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

type MobileTab = "board" | "agents" | "feed" | "chat";

function MobileBottomNav({
  activeTab,
  onTabChange,
}: {
  activeTab: MobileTab;
  onTabChange: (tab: MobileTab) => void;
}) {
  const reviewTasks = useQuery(api.tasks.listTasksByStatus, { status: "review" });
  const reviewCount = reviewTasks?.length ?? 0;

  const tabs: { key: MobileTab; label: string; icon: string }[] = [
    { key: "board", label: "Board", icon: "⊞" },
    { key: "agents", label: "Agents", icon: "◈" },
    { key: "feed", label: "Feed", icon: "◎" },
    { key: "chat", label: "Chat", icon: "◉" },
  ];

  return (
    <nav
      className="shrink-0 border-t border-white/10 bg-black/80 backdrop-blur-sm"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="flex">
        {tabs.map(({ key, label, icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => onTabChange(key)}
            className={`flex flex-1 flex-col items-center gap-0.5 py-3 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
              activeTab === key
                ? "text-sky-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className="text-base leading-none">{icon}</span>
            {label}
            {activeTab === key && (
              <span className="h-0.5 w-4 rounded-full bg-sky-400" />
            )}
          </button>
        ))}
        <a
          href="/review"
          className="relative flex flex-1 flex-col items-center gap-0.5 py-3 text-xs font-medium text-zinc-400 transition hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
        >
          {reviewCount > 0 && (
            <span className="absolute right-[18%] top-2 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white">
              {reviewCount}
            </span>
          )}
          <span className="text-base leading-none">◷</span>
          Review
        </a>
        <a
          href="/track"
          className="relative flex flex-1 flex-col items-center gap-0.5 py-3 text-xs font-medium text-zinc-400 transition hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
        >
          <span className="text-base leading-none">◈</span>
          Track
        </a>
      </div>
    </nav>
  );
}

function MobileKanbanBoard({
  onOpenTask,
  filterText,
  agentScope,
  compact,
}: {
  onOpenTask: (taskId: string) => void;
  filterText: string;
  agentScope: string;
  compact: boolean;
}) {
  const [activeColIdx, setActiveColIdx] = useState(2); // default to In Progress
  const scrollRef = useRef<HTMLDivElement>(null);

  function scrollToCol(idx: number) {
    const el = scrollRef.current;
    if (!el) return;
    const colWidth = el.scrollWidth / COLUMNS.length;
    el.scrollTo({ left: colWidth * idx, behavior: "smooth" });
    setActiveColIdx(idx);
  }

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const colWidth = el.scrollWidth / COLUMNS.length;
    const idx = Math.round(el.scrollLeft / colWidth);
    setActiveColIdx(idx);
  }

  useEffect(() => {
    // Scroll to In Progress on mount
    const el = scrollRef.current;
    if (!el) return;
    const timer = setTimeout(() => {
      const colWidth = el.scrollWidth / COLUMNS.length;
      el.scrollLeft = colWidth * activeColIdx;
    }, 50);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Lane selector tabs */}
      <div className="flex shrink-0 gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {COLUMNS.map((col, idx) => (
          <button
            key={col.key}
            type="button"
            onClick={() => scrollToCol(idx)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
              activeColIdx === idx
                ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40"
            }`}
          >
            {col.label}
          </button>
        ))}
      </div>

      {/* Swipeable columns */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        style={{ touchAction: "pan-x" }}
      >
        {COLUMNS.map((col) => (
          <div
            key={col.key}
            className="h-full w-[92vw] max-w-sm shrink-0 snap-start px-3 pb-2"
          >
            <KanbanColumn
              status={col.key}
              label={col.label}
              onOpenTask={onOpenTask}
              compact={compact}
              filterText={filterText}
              agentScope={agentScope}
            />
          </div>
        ))}
      </div>

      {/* Dot position indicator */}
      <div className="flex shrink-0 justify-center gap-1.5 py-2">
        {COLUMNS.map((_, idx) => (
          <button
            key={idx}
            type="button"
            aria-label={`Go to ${COLUMNS[idx].label} lane`}
            onClick={() => scrollToCol(idx)}
            className={`rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
              activeColIdx === idx
                ? "h-1.5 w-4 bg-sky-400"
                : "h-1.5 w-1.5 bg-zinc-600"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Activity Toast Overlay ────────────────────────────────────────────────────

type ToastEntry = {
  id: string;
  actorInitial: string;
  actorName: string;
  text: string;
  taskId?: string;
};

function ActivityToastOverlay({ onOpenTask }: { onOpenTask: (taskId: string) => void }) {
  const activitiesRaw = useQuery(api.tasks.listActivities, { limit: 15 });
  const agentsRaw = useQuery(api.tasks.listAgentStatuses, {});
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    if (!activitiesRaw || !agentsRaw) return;

    const agentMap = new Map((agentsRaw as AgentRecord[]).map((a) => [a._id, a.name]));

    if (!initializedRef.current) {
      initializedRef.current = true;
      (activitiesRaw as ActivityRecord[]).forEach((a) => seenRef.current.add(a._id));
      return;
    }

    const newOnes = (activitiesRaw as ActivityRecord[]).filter((a) => !seenRef.current.has(a._id));
    if (newOnes.length === 0) return;

    newOnes.forEach((a) => seenRef.current.add(a._id));

    [...newOnes].reverse().forEach((activity) => {
      const actorName = activity.actorAgentId
        ? (agentMap.get(activity.actorAgentId) ?? "System")
        : "System";
      const toast: ToastEntry = {
        id: activity._id,
        actorInitial: actorName[0]?.toUpperCase() ?? "S",
        actorName,
        text: activity.text,
        taskId: activity.taskId,
      };

      setToasts((prev) => {
        const combined = [...prev, toast];
        const overflow = combined.slice(0, combined.length - 3);
        overflow.forEach((t) => {
          const timer = timersRef.current.get(t.id);
          if (timer) { clearTimeout(timer); timersRef.current.delete(t.id); }
        });
        return combined.slice(-3);
      });

      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        timersRef.current.delete(toast.id);
      }, 5000);
      timersRef.current.set(toast.id, timer);
    });
  }, [activitiesRaw, agentsRaw]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 20,
        right: 20,
        zIndex: 50,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        pointerEvents: "none",
      }}
    >
      {[...toasts].reverse().map((toast) => (
        <div
          key={toast.id}
          className="activity-toast"
          onMouseEnter={() => setExpandedId(toast.id)}
          onMouseLeave={() => setExpandedId(null)}
          onClick={() => toast.taskId && onOpenTask(toast.taskId)}
          style={{
            pointerEvents: "auto",
            cursor: toast.taskId ? "pointer" : "default",
            background: "rgba(8, 14, 28, 0.92)",
            borderLeft: "3px solid #3b82f6",
            borderRadius: 8,
            padding: expandedId === toast.id ? "10px 14px" : "7px 12px",
            backdropFilter: "blur(12px)",
            boxShadow: "0 4px 20px rgba(2,6,23,0.5)",
            minWidth: 260,
            maxWidth: 340,
            transition: "padding 0.15s",
            fontFamily: "var(--font-sans)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div
              style={{
                width: 24,
                height: 24,
                borderRadius: "50%",
                background: "rgba(59,130,246,0.2)",
                border: "1px solid rgba(59,130,246,0.4)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 11,
                fontWeight: 700,
                color: "#93c5fd",
                flexShrink: 0,
              }}
            >
              {toast.actorInitial}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: "#93c5fd" }}>
                {toast.actorName}
              </span>
              <span style={{ fontSize: 11, color: "#94a3b8", marginLeft: 5 }}>
                {expandedId === toast.id
                  ? toast.text
                  : toast.text.length > 48
                  ? toast.text.slice(0, 48) + "…"
                  : toast.text}
              </span>
            </div>
          </div>
          {expandedId === toast.id && toast.taskId && (
            <div style={{ marginTop: 6, fontSize: 10, color: "#3b82f6", fontWeight: 600 }}>
              Click to open task →
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

type SecretRecord = {
  key: string;
  value: string;
  description: string;
  updatedAt: number;
  createdAt: number;
};

type BulkEntry = { key: string; value: string; selected: boolean };

function parseEnvText(text: string): BulkEntry[] {
  const entries: BulkEntry[] = [];
  const seen = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1).trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    entries.push({ key, value, selected: true });
  }
  return entries;
}

function SecretsPanel({ onClose }: { onClose: () => void }) {
  const [secrets, setSecrets] = useState<SecretRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);

  // Form state
  const [formKey, setFormKey] = useState("");
  const [formValue, setFormValue] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // Bulk import state
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkEntries, setBulkEntries] = useState<BulkEntry[]>([]);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkResults, setBulkResults] = useState<{ ok: number; failed: string[] } | null>(null);

  async function fetchSecrets() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/secrets");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSecrets(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load secrets");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void fetchSecrets(); }, []);

  function toggleReveal(key: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* ignore */ }
  }

  function startEdit(secret: SecretRecord) {
    setEditingKey(secret.key);
    setFormKey(secret.key);
    setFormValue(secret.value);
    setFormDesc(secret.description);
    setSaveError("");
  }

  function cancelForm() {
    setEditingKey(null);
    setFormKey("");
    setFormValue("");
    setFormDesc("");
    setSaveError("");
  }

  async function handleSave() {
    if (!formKey.trim() || !formValue.trim()) {
      setSaveError("Key and value are required");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const res = await fetch("/api/secrets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: formKey.trim(), value: formValue, description: formDesc }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      cancelForm();
      await fetchSecrets();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(key: string) {
    try {
      await fetch(`/api/secrets?key=${encodeURIComponent(key)}`, { method: "DELETE" });
      setDeleteConfirm(null);
      await fetchSecrets();
    } catch { /* ignore */ }
  }

  function handleBulkTextChange(text: string) {
    setBulkText(text);
    setBulkEntries(parseEnvText(text));
    setBulkResults(null);
  }

  function toggleBulkEntry(key: string) {
    setBulkEntries((prev) =>
      prev.map((e) => (e.key === key ? { ...e, selected: !e.selected } : e))
    );
  }

  async function handleBulkImport() {
    const toImport = bulkEntries.filter((e) => e.selected);
    if (!toImport.length) return;
    setBulkImporting(true);
    setBulkResults(null);
    let ok = 0;
    const failed: string[] = [];
    for (const entry of toImport) {
      try {
        const res = await fetch("/api/secrets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: entry.key, value: entry.value }),
        });
        if (res.ok) { ok++; } else { failed.push(entry.key); }
      } catch { failed.push(entry.key); }
    }
    setBulkImporting(false);
    setBulkResults({ ok, failed });
    if (ok > 0) {
      setBulkText("");
      setBulkEntries([]);
      await fetchSecrets();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="glass-panel flex h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="text-lg">🔐</span>
            <h2 className="text-base font-semibold text-zinc-100">Secrets</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close secrets panel"
            className="rounded p-1 text-zinc-400 transition hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
          {loading ? (
            <p className="text-sm text-zinc-400">Loading…</p>
          ) : error ? (
            <p className="text-sm text-rose-400">{error}</p>
          ) : (
            <>
              {secrets.length === 0 ? (
                <p className="text-sm text-zinc-500">No secrets yet. Add one below.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-left text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                      <th className="pb-2 pr-4">Key</th>
                      <th className="pb-2 pr-4">Value</th>
                      <th className="pb-2 pr-4">Description</th>
                      <th className="pb-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secrets.map((s) => (
                      <tr key={s.key} className="border-b border-white/5 last:border-0">
                        <td className="py-2.5 pr-4 font-mono text-xs text-sky-300">{s.key}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs">
                          <span className="select-none text-zinc-400">
                            {revealed.has(s.key) ? s.value : "••••••••"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-zinc-400">{s.description || "—"}</td>
                        <td className="py-2.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleReveal(s.key)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-zinc-400 ring-1 ring-white/10 transition hover:text-zinc-100 hover:ring-white/25"
                            >
                              {revealed.has(s.key) ? "Hide" : "Reveal"}
                            </button>
                            <button
                              type="button"
                              onClick={() => copyValue(s.key, s.value)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-zinc-400 ring-1 ring-white/10 transition hover:text-zinc-100 hover:ring-white/25"
                            >
                              {copied === s.key ? "Copied!" : "Copy"}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(s)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-zinc-400 ring-1 ring-white/10 transition hover:text-zinc-100 hover:ring-white/25"
                            >
                              Edit
                            </button>
                            {deleteConfirm === s.key ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(s.key)}
                                  className="rounded px-1.5 py-0.5 text-[10px] text-rose-300 ring-1 ring-rose-400/30 transition hover:bg-rose-500/20"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirm(null)}
                                  className="rounded px-1.5 py-0.5 text-[10px] text-zinc-400 ring-1 ring-white/10"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirm(s.key)}
                                className="rounded px-1.5 py-0.5 text-[10px] text-rose-400 ring-1 ring-rose-400/20 transition hover:bg-rose-500/20"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {/* Add / Edit form */}
              <div className="mt-6">
                <h3 className="mb-3 text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                  {editingKey ? `Edit "${editingKey}"` : "Add Secret"}
                </h3>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <input
                    placeholder="KEY_NAME"
                    value={formKey}
                    onChange={(e) => setFormKey(e.target.value)}
                    disabled={!!editingKey}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-50"
                  />
                  <input
                    placeholder="value"
                    value={formValue}
                    onChange={(e) => setFormValue(e.target.value)}
                    type="text"
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                  <input
                    placeholder="description (optional)"
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                    >
                      {saving ? "Saving…" : editingKey ? "Update" : "Add"}
                    </button>
                    {editingKey ? (
                      <button
                        type="button"
                        onClick={cancelForm}
                        className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-400 transition hover:text-zinc-100"
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                </div>
                {saveError ? <p className="mt-2 text-xs text-rose-400">{saveError}</p> : null}
              </div>

              {/* Bulk import */}
              <div className="mt-6 border-t border-white/10 pt-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                    Bulk Import
                  </h3>
                  <button
                    type="button"
                    onClick={() => { setShowBulk((v) => !v); setBulkText(""); setBulkEntries([]); setBulkResults(null); }}
                    className="rounded px-2 py-0.5 text-[10px] text-zinc-400 ring-1 ring-white/10 transition hover:text-zinc-100 hover:ring-white/25"
                  >
                    {showBulk ? "Cancel" : "Paste .env"}
                  </button>
                </div>

                {showBulk ? (
                  <div className="mt-3 space-y-3">
                    <textarea
                      value={bulkText}
                      onChange={(e) => handleBulkTextChange(e.target.value)}
                      placeholder={"# Paste .env contents here\nTELEGRAM_BOT_TOKEN=abc123\nAPI_KEY=xyz..."}
                      rows={6}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />

                    {bulkEntries.length > 0 ? (
                      <>
                        <div className="rounded-lg border border-white/10 bg-zinc-900/60">
                          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                              {bulkEntries.filter((e) => e.selected).length} of {bulkEntries.length} selected
                            </span>
                            <div className="flex gap-2">
                              <button type="button" onClick={() => setBulkEntries((p) => p.map((e) => ({ ...e, selected: true })))} className="text-[10px] text-zinc-400 hover:text-zinc-200">All</button>
                              <button type="button" onClick={() => setBulkEntries((p) => p.map((e) => ({ ...e, selected: false })))} className="text-[10px] text-zinc-400 hover:text-zinc-200">None</button>
                            </div>
                          </div>
                          <ul className="max-h-48 overflow-y-auto divide-y divide-white/5">
                            {bulkEntries.map((entry) => (
                              <li key={entry.key} className="flex items-center gap-3 px-3 py-2">
                                <input
                                  type="checkbox"
                                  checked={entry.selected}
                                  onChange={() => toggleBulkEntry(entry.key)}
                                  className="h-3 w-3 accent-sky-500"
                                />
                                <span className="flex-1 font-mono text-xs text-sky-300">{entry.key}</span>
                                <span className="font-mono text-[10px] text-zinc-600">••••••</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        {bulkResults ? (
                          <p className={`text-xs ${bulkResults.failed.length ? "text-amber-400" : "text-emerald-400"}`}>
                            {bulkResults.ok > 0 ? `Imported ${bulkResults.ok} secret${bulkResults.ok !== 1 ? "s" : ""}. ` : ""}
                            {bulkResults.failed.length > 0 ? `Failed: ${bulkResults.failed.join(", ")}` : ""}
                          </p>
                        ) : null}

                        <button
                          type="button"
                          onClick={handleBulkImport}
                          disabled={bulkImporting || bulkEntries.filter((e) => e.selected).length === 0}
                          className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                        >
                          {bulkImporting
                            ? "Importing…"
                            : `Import ${bulkEntries.filter((e) => e.selected).length} secret${bulkEntries.filter((e) => e.selected).length !== 1 ? "s" : ""}`}
                        </button>
                      </>
                    ) : bulkText.trim() ? (
                      <p className="text-xs text-zinc-500">No valid KEY=value pairs found.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ReviewNavButton() {
  const reviewTasks = useQuery(api.tasks.listTasksByStatus, { status: "review" });
  const count = reviewTasks?.length ?? 0;
  return (
    <div className="flex items-center gap-2">
      <a
        href="/track"
        className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
      >
        ◈ Track
      </a>
      <a
        href="/review"
        className="relative flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-sky-200 transition hover:bg-sky-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
      >
        ◷ Review
        {count > 0 && (
          <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white">
            {count}
          </span>
        )}
      </a>
    </div>
  );
}

function UsageIndicator() {
  const [expanded, setExpanded] = useState(false);
  const summary = useQuery(api.usage.getUsageSummary, { hours: 24 });

  if (!summary || !summary.totals) return null;

  const { totals, byAgent, byChannel } = summary;
  const costStr = totals.totalCostUsd > 0 ? `$${totals.totalCostUsd.toFixed(2)}` : "$0";
  const tokensStr = ((totals.inputTokens + totals.outputTokens) / 1000).toFixed(1) + "k";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-emerald-200 transition hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
      >
        {costStr} &middot; {tokensStr} tokens
      </button>
      {expanded ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-white/10 bg-zinc-900/95 p-4 text-xs text-zinc-300 shadow-xl backdrop-blur-md">
          <h4 className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-400">Last 24h Usage</h4>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <div>
              <span className="text-zinc-500">Input</span>
              <p className="font-mono text-zinc-100">{totals.inputTokens.toLocaleString()}</p>
            </div>
            <div>
              <span className="text-zinc-500">Output</span>
              <p className="font-mono text-zinc-100">{totals.outputTokens.toLocaleString()}</p>
            </div>
            <div>
              <span className="text-zinc-500">Cost</span>
              <p className="font-mono text-zinc-100">${totals.totalCostUsd.toFixed(4)}</p>
            </div>
            <div>
              <span className="text-zinc-500">Transactions</span>
              <p className="font-mono text-zinc-100">{totals.transactions}</p>
            </div>
          </div>
          {Object.keys(byAgent).length > 0 ? (
            <>
              <h4 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">By Agent</h4>
              <div className="mb-3 space-y-1">
                {Object.entries(byAgent).map(([name, data]) => (
                  <div key={name} className="flex items-center justify-between">
                    <span className="text-zinc-300">{name}</span>
                    <span className="font-mono text-zinc-400">
                      ${(data as { totalCostUsd: number }).totalCostUsd.toFixed(3)} &middot; {(data as { transactions: number }).transactions} txns
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {Object.keys(byChannel).length > 0 ? (
            <>
              <h4 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">By Channel</h4>
              <div className="space-y-1">
                {Object.entries(byChannel).map(([name, data]) => (
                  <div key={name} className="flex items-center justify-between">
                    <span className="text-zinc-300">{name}</span>
                    <span className="font-mono text-zinc-400">
                      ${(data as { totalCostUsd: number }).totalCostUsd.toFixed(3)} &middot; {(data as { transactions: number }).transactions} txns
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DashboardContent() {
  const createTask = useMutation(api.tasks.createTask);
  const generateDocumentUploadUrl = useMutation(api.tasks.generateDocumentUploadUrl);
  const attachUploadedDocument = useMutation(api.tasks.attachUploadedDocument);
  const trackInteraction = useMutation(api.tasks.trackInteraction);
  const upsertAgentStatus = useMutation(api.tasks.upsertAgentStatus);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>("inbox");
  const [attachFiles, setAttachFiles] = useState<File[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [compactDensity, setCompactDensity] = useState(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [createTaskError, setCreateTaskError] = useState<string | null>(null);
  const [enabledQaFlags, setEnabledQaFlags] = useState<string[]>([]);
  const [copiedQaUrl, setCopiedQaUrl] = useState(false);
  const [isQaMode, setIsQaMode] = useState(false);
  const agentsQuery = useQuery(api.tasks.listAgentStatuses, {});
  const availableAgents = useMemo(() => sortAgentsByRole((agentsQuery ?? []) as AgentRecord[]), [agentsQuery]);
  const [rightRailFilter, setRightRailFilter] = useState("");
  const [statusScope, setStatusScope] = useState<"all" | TaskStatus>("all");
  const [actionTypeScope, setActionTypeScope] = useState<ActionTypeScope>("all");
  const [agentScope, setAgentScope] = useState("all");
  const [mobileTab, setMobileTab] = useState<MobileTab>("board");
  const [showMobileFilter, setShowMobileFilter] = useState(false);
  const [viewMode, setViewMode] = useState<"board" | "floor">("board");
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [showSecretsPanel, setShowSecretsPanel] = useState(false);
  const isMobile = useIsMobile();

  const canSubmit = useMemo(() => title.trim().length > 0, [title]);

  // Deep-link: read ?task=<id> from URL on mount and open the drawer
  const taskUrlSyncInitialized = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const taskId = url.searchParams.get("task");
    if (taskId) setSelectedTaskId(taskId);
  }, []);

  // Deep-link: keep ?task= URL param in sync with selectedTaskId
  useEffect(() => {
    if (!taskUrlSyncInitialized.current) {
      taskUrlSyncInitialized.current = true;
      return; // skip first render — let mount effect read URL first
    }
    const url = new URL(window.location.href);
    if (selectedTaskId) {
      url.searchParams.set("task", selectedTaskId);
    } else {
      url.searchParams.delete("task");
    }
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }, [selectedTaskId]);

  function handleOpenTask(taskId: string) {
    setSelectedTaskId(taskId);
    void trackInteraction({ interactionType: "task_opened", taskId: taskId as never, text: `Opened task ${taskId}` });
  }

  function onToggleQaFlag(
    flag:
      | "qaFailCreateTask"
      | "qaFailStatusUpdate"
      | "qaFailSaveDetails"
      | "qaFailPostComment"
      | "qaFailDocumentUpload",
  ) {
    if (typeof window === "undefined") {
      return;
    }

    const url = new URL(window.location.href);
    if (url.searchParams.get("qa") !== "on") {
      return;
    }

    const currentlyEnabled = url.searchParams.get(flag) === "1";

    if (currentlyEnabled) {
      url.searchParams.delete(flag);
    } else {
      url.searchParams.set(flag, "1");
    }

    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    setIsQaMode(url.searchParams.get("qa") === "on");
    setEnabledQaFlags(getEnabledQaFlags());
  }

  function onClearQaFlags() {
    if (typeof window === "undefined") {
      return;
    }

    const url = new URL(window.location.href);
    [
      "qaFailCreateTask",
      "qaFailStatusUpdate",
      "qaFailSaveDetails",
      "qaFailPostComment",
      "qaFailDocumentUpload",
    ].forEach((flag) => url.searchParams.delete(flag));

    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
    setEnabledQaFlags([]);
    setIsQaMode(url.searchParams.get("qa") === "on");
  }

  async function onCopyQaScenarioUrl() {
    if (typeof window === "undefined" || !navigator.clipboard) {
      return;
    }

    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedQaUrl(true);
      window.setTimeout(() => setCopiedQaUrl(false), 1600);
    } catch {
      setCopiedQaUrl(false);
    }
  }

  useEffect(() => {
    window.localStorage.setItem("missiondeck:density", compactDensity ? "compact" : "comfortable");
  }, [compactDensity]);

  // No hardcoded owner heartbeat — agents register themselves via the API

  useEffect(() => {
    setIsQaMode(isQaModeEnabled());
    setEnabledQaFlags(getEnabledQaFlags());
  }, []);

  useEffect(() => {
    if (!isCreateTaskOpen) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsCreateTaskOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isCreateTaskOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "c" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      const isTypingContext =
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target?.isContentEditable;

      if (isTypingContext || isCreateTaskOpen) {
        return;
      }

      event.preventDefault();
      setCreateTaskError(null);
      setIsCreateTaskOpen(true);
      void trackInteraction({ interactionType: "shortcut_used", shortcut: "C", text: "Used shortcut: C (open create task)" });
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isCreateTaskOpen, trackInteraction]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    setCreateTaskError(null);
    setIsCreatingTask(true);
    try {
      if (shouldSimulateCreateTaskFailure()) {
        throw new Error("QA simulated create-task failure");
      }

      const taskId = await createTask({
        title: title.trim(),
        description: description.trim() || undefined,
        status,
      });

      // Upload any queued file attachments
      for (const file of attachFiles) {
        const uploadUrl = await generateDocumentUploadUrl({});
        const result = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (result.ok) {
          const payload = (await result.json()) as { storageId: string };
          await attachUploadedDocument({
            taskId: taskId as never,
            title: file.name,
            storageId: payload.storageId as never,
            contentType: file.type || undefined,
            sizeBytes: file.size,
          });
        }
      }

      setTitle("");
      setDescription("");
      setStatus("inbox");
      setAttachFiles([]);
      setIsCreateTaskOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown task create error";
      setCreateTaskError(`Unable to create task: ${message}`);
    } finally {
      setIsCreatingTask(false);
    }
  }

  const qaPanel = isQaMode ? (
    <div className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
      <p>
        {enabledQaFlags.length > 0
          ? `QA simulation flags active: ${enabledQaFlags.join(", ")}.`
          : "QA simulation flags are currently disabled."}{" "}
        Disable flags for normal behavior.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {([
          ["qaFailCreateTask", "Create fail"],
          ["qaFailStatusUpdate", "Status fail"],
          ["qaFailSaveDetails", "Save-details fail"],
          ["qaFailPostComment", "Comment fail"],
          ["qaFailDocumentUpload", "Upload fail"],
        ] as const).map(([flag, label]) => {
          const active = enabledQaFlags.includes(flag);
          return (
            <button
              key={flag}
              type="button"
              aria-pressed={active}
              onClick={() => onToggleQaFlag(flag)}
              className={`rounded-full px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 ${
                active
                  ? "bg-amber-300/30 text-amber-50 ring-1 ring-amber-200/40"
                  : "bg-black/25 text-amber-100 ring-1 ring-amber-200/20 hover:bg-black/35"
              }`}
            >
              {label}: {active ? "On" : "Off"}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onClearQaFlags}
          disabled={enabledQaFlags.length === 0}
          className="rounded-full border border-amber-200/30 bg-black/25 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-amber-100 transition hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reset flags
        </button>
        <button
          type="button"
          onClick={() => void onCopyQaScenarioUrl()}
          className="rounded-full border border-amber-200/30 bg-black/25 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-amber-100 transition hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
        >
          {copiedQaUrl ? "Copied" : "Copy QA URL"}
        </button>
      </div>
    </div>
  ) : null;

  if (isMobile) {
    return (
      <main
        className="flex w-full flex-col overflow-hidden text-zinc-100"
        style={{ height: "100dvh" }}
      >
        {/* Mobile sticky header */}
        <header className="shrink-0 border-b border-white/10 bg-black/70 px-4 pb-3 pt-4 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <img src="/logo.svg" alt="MissionDeck" className="h-8 w-8 shrink-0" />
              <div>
                <h1 className="text-lg font-bold tracking-tight text-zinc-100">MissionDeck</h1>
                <p className="text-[10px] text-zinc-400">Mission control</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMobileFilter((v) => !v)}
                aria-pressed={showMobileFilter}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                  showMobileFilter || rightRailFilter || agentScope !== "all"
                    ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                    : "bg-zinc-800/60 text-zinc-300 ring-1 ring-zinc-600/40"
                }`}
              >
                Filter
              </button>
              <button
                type="button"
                aria-label="Create task"
                aria-haspopup="dialog"
                aria-controls="create-task-dialog"
                aria-expanded={isCreateTaskOpen}
                onClick={() => {
                  setCreateTaskError(null);
                  setIsCreateTaskOpen(true);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-500 text-lg font-bold text-white shadow-lg transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
              >
                +
              </button>
            </div>
          </div>

          {/* KPI strip */}
          <div className="mt-3">
            <MobileKpiStrip />
          </div>

          {/* Collapsible filter */}
          {showMobileFilter ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                Search
                <input
                  value={rightRailFilter}
                  onChange={(event) => setRightRailFilter(event.target.value)}
                  className="field mt-1 w-full rounded-lg px-2.5 py-1.5 text-sm"
                  placeholder="Filter…"
                />
              </label>
              <label className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                Agent
                <select
                  value={agentScope}
                  onChange={(event) => setAgentScope(event.target.value)}
                  className="field mt-1 w-full rounded-lg px-2.5 py-1.5 text-sm"
                >
                  <option value="all">All agents</option>
                  {availableAgents.map((agent) => (
                    <option key={String(agent._id)} value={agent.name}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
        </header>

        {qaPanel ? <div className="shrink-0 px-4 py-2">{qaPanel}</div> : null}

        {/* Tab content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {mobileTab === "board" ? (
            <MobileKanbanBoard
              onOpenTask={handleOpenTask}
              filterText={rightRailFilter}
              agentScope={agentScope}
              compact={true}
            />
          ) : null}
          {mobileTab === "agents" ? (
            <div className="h-full overflow-hidden px-3 py-3">
              <AgentRail filterText={rightRailFilter} statusScope={statusScope} agentScope={agentScope} />
            </div>
          ) : null}
          {mobileTab === "feed" ? (
            <div className="flex h-full flex-col overflow-hidden px-3 py-3">
              {/* Feed filter pills */}
              <div className="mb-2 flex shrink-0 flex-wrap gap-1.5">
                {(["all", "status", "comment", "created"] as ActionTypeScope[]).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={actionTypeScope === scope}
                    onClick={() => setActionTypeScope(scope)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                      actionTypeScope === scope
                        ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                        : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40"
                    }`}
                  >
                    {scope === "all" ? "All" : scope === "status" ? "Status" : scope === "comment" ? "Comments" : "Created"}
                  </button>
                ))}
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <ActivityFeed
                  filterText={rightRailFilter}
                  statusScope={statusScope}
                  actionTypeScope={actionTypeScope}
                  agentScope={agentScope}
                  onTaskClick={handleOpenTask}
                />
              </div>
            </div>
          ) : null}
          {mobileTab === "chat" ? (
            <ChatPanel onClose={() => setMobileTab("board")} isMobile />
          ) : null}
        </div>

        {/* Mobile bottom nav */}
        <MobileBottomNav activeTab={mobileTab} onTabChange={setMobileTab} />

        <CreateTaskDialog
          isOpen={isCreateTaskOpen}
          onClose={() => setIsCreateTaskOpen(false)}
          title={title}
          description={description}
          status={status}
          onTitleChange={setTitle}
          onDescriptionChange={setDescription}
          onStatusChange={setStatus}
          onSubmit={onSubmit}
          canSubmit={canSubmit}
          isCreatingTask={isCreatingTask}
          createTaskError={createTaskError}
          attachFiles={attachFiles}
          onAttachFilesChange={setAttachFiles}
        />

        {selectedTaskId ? <TaskDetailDrawer key={selectedTaskId} taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} /> : null}
      </main>
    );
  }

  return (
    <main className="flex h-[100dvh] w-full flex-col overflow-hidden px-5 py-6 text-zinc-100 xl:px-8 2xl:px-10">
      <header className="mb-4 flex shrink-0 flex-col gap-2">
        <h1 className="flex items-center gap-3">
          <img src="/logo.svg" alt="MissionDeck" className="h-10 w-10 shrink-0" />
          <span className="text-3xl font-semibold tracking-tight text-zinc-100">MissionDeck</span>
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-300">Realtime dashboard for your AI assistants.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="Create task (shortcut: C)"
              aria-keyshortcuts="C"
              aria-haspopup="dialog"
              aria-controls="create-task-dialog"
              aria-expanded={isCreateTaskOpen}
              onClick={() => {
                setCreateTaskError(null);
                setIsCreateTaskOpen(true);
              }}
              className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
            >
              Create Task (C)
            </button>
            <button
              type="button"
              aria-pressed={compactDensity}
              onClick={() => setCompactDensity((current) => !current)}
              className="min-w-[150px] rounded-lg border border-sky-300/30 bg-sky-500/10 px-3 py-1.5 text-center text-xs font-semibold uppercase tracking-[0.12em] text-sky-200 transition hover:bg-sky-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
            >
              Density: {compactDensity ? "Compact" : "Comfortable"}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "floor"}
              onClick={() => setViewMode((v) => v === "board" ? "floor" : "board")}
              className={`min-w-[120px] rounded-lg border px-3 py-1.5 text-center text-xs font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60 ${
                viewMode === "floor"
                  ? "border-violet-400/50 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30"
                  : "border-sky-300/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
              }`}
            >
              {viewMode === "floor" ? "🗂 Board" : "🏢 Floor"}
            </button>
            <ReviewNavButton />
            <UsageIndicator />
            <PushNotificationBell />
            <button
              type="button"
              aria-label="Secrets"
              onClick={() => setShowSecretsPanel(true)}
              className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-amber-200 transition hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
            >
              🔐 Secrets
            </button>
            <button
              type="button"
              aria-label="Logout"
              onClick={async () => {
                await fetch("/api/auth", { method: "DELETE" });
                window.location.href = "/login";
              }}
              className="rounded-lg border border-zinc-600/40 bg-zinc-700/20 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400 transition hover:bg-zinc-700/40 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      {showSecretsPanel ? <SecretsPanel onClose={() => setShowSecretsPanel(false)} /> : null}

      {qaPanel ? <div className="mb-4">{qaPanel}</div> : null}

      <section className="min-h-0 flex-1 overflow-hidden">
        {viewMode === "floor" ? (
          <>
            <AgentFloor agents={availableAgents} />
            <ActivityToastOverlay onOpenTask={handleOpenTask} />
          </>
        ) : (
        <div className="grid h-full min-h-0 gap-4 xl:grid-cols-[280px_1fr] 2xl:grid-cols-[280px_1fr_320px]">
          <AgentRail filterText={rightRailFilter} statusScope={statusScope} agentScope={agentScope} />
          <div className="flex min-h-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-x-visible sm:pb-0 xl:grid-cols-3 2xl:grid-cols-5">
            {COLUMNS.filter((column) => statusScope === "all" || column.key === statusScope).map((column) => (
              <div key={column.key} className="min-h-0 min-w-[260px] snap-start sm:min-w-0">
                <KanbanColumn
                  status={column.key}
                  label={column.label}
                  onOpenTask={handleOpenTask}
                  compact={compactDensity}
                  filterText={rightRailFilter}
                  agentScope={agentScope}
                />
              </div>
            ))}
          </div>
          <section className="glass-panel flex min-h-0 flex-col xl:col-span-2 2xl:col-span-1">
            {/* Right rail header */}
            <div className="shrink-0 border-b border-white/10 p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-300">
                  Live Activity Timeline
                </h2>
                <input
                  aria-label="Filter activity"
                  value={rightRailFilter}
                  onChange={(event) => setRightRailFilter(event.target.value)}
                  className="field h-7 w-40 rounded-lg px-2.5 text-xs"
                  placeholder="Search…"
                />
              </div>

              {/* Action type pills */}
              <div className="mb-2 flex flex-wrap gap-1.5">
                <span className="self-center text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-500">Type</span>
                {([
                  ["all", "All"],
                  ["status", "Status"],
                  ["comment", "Comments"],
                  ["document", "Docs"],
                  ["created", "Created"],
                  ["mention", "Mentions"],
                ] as [ActionTypeScope, string][]).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={actionTypeScope === value}
                    onClick={() => setActionTypeScope(value)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                      actionTypeScope === value
                        ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                        : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40 hover:bg-zinc-700/60"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Status pills */}
              <div className="mb-2 flex flex-wrap gap-1.5">
                <span className="self-center text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-500">Status</span>
                <button
                  type="button"
                  aria-pressed={statusScope === "all"}
                  onClick={() => setStatusScope("all")}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                    statusScope === "all"
                      ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                      : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40 hover:bg-zinc-700/60"
                  }`}
                >
                  All
                </button>
                {COLUMNS.map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    aria-pressed={statusScope === col.key}
                    onClick={() => setStatusScope(statusScope === col.key ? "all" : col.key)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                      statusScope === col.key
                        ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                        : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40 hover:bg-zinc-700/60"
                    }`}
                  >
                    {col.label}
                  </button>
                ))}
              </div>

              {/* Agent pills */}
              {availableAgents.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  <span className="self-center text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-500">Agent</span>
                  <button
                    type="button"
                    aria-pressed={agentScope === "all"}
                    onClick={() => setAgentScope("all")}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                      agentScope === "all"
                        ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                        : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40 hover:bg-zinc-700/60"
                    }`}
                  >
                    All
                  </button>
                  {availableAgents.map((agent) => (
                    <button
                      key={String(agent._id)}
                      type="button"
                      aria-pressed={agentScope === agent.name}
                      onClick={() => setAgentScope(agentScope === agent.name ? "all" : agent.name)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                        agentScope === agent.name
                          ? "bg-sky-500/30 text-sky-100 ring-1 ring-sky-300/40"
                          : "bg-zinc-800/60 text-zinc-400 ring-1 ring-zinc-600/40 hover:bg-zinc-700/60"
                      }`}
                    >
                      {agent.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Activity feed — only content in right rail, no notifications */}
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <ActivityFeed
                embedded
                filterText={rightRailFilter}
                statusScope={statusScope}
                actionTypeScope={actionTypeScope}
                agentScope={agentScope}
                onTaskClick={handleOpenTask}
              />
            </div>
          </section>
        </div>
        )}
      </section>

      <CreateTaskDialog
        isOpen={isCreateTaskOpen}
        onClose={() => setIsCreateTaskOpen(false)}
        title={title}
        description={description}
        status={status}
        onTitleChange={setTitle}
        onDescriptionChange={setDescription}
        onStatusChange={setStatus}
        onSubmit={onSubmit}
        canSubmit={canSubmit}
        isCreatingTask={isCreatingTask}
        createTaskError={createTaskError}
        attachFiles={attachFiles}
        onAttachFilesChange={setAttachFiles}
      />

      {selectedTaskId ? <TaskDetailDrawer taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} /> : null}

      <ChatFAB onClick={() => setIsChatOpen((v) => !v)} isOpen={isChatOpen} />
      {isChatOpen ? <ChatPanel onClose={() => setIsChatOpen(false)} /> : null}
    </main>
  );
}

export function Dashboard() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return <SetupNotice />;
  }

  return <DashboardContent />;
}
