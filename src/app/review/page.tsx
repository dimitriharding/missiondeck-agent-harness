"use client";

import { useState, FormEvent, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { Streamdown } from "streamdown";
import { api } from "../../../convex/_generated/api";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "";
const AGENT_API_KEY = process.env.NEXT_PUBLIC_AGENT_API_KEY ?? "";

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

type TaskRecord = {
  _id: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string;
  status: string;
  priority?: "low" | "medium" | "high";
  assigneeId?: string;
  assigneeName?: string;
  assigneeStatus?: string;
  updatedAt?: number;
  createdAt?: number;
};

type AgentRecord = {
  _id: string;
  name: string;
  role?: string;
  avatarUrl?: string;
};

type MessageRecord = {
  _id: string;
  body: string;
  senderAgentId?: string;
  senderName?: string;
  createdAt: number;
};

const PRIORITY_STYLE: Record<string, string> = {
  high: "bg-red-500/20 text-red-300 ring-1 ring-red-400/30",
  medium: "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30",
  low: "bg-zinc-700/50 text-zinc-400 ring-1 ring-zinc-600/30",
};

// ─── Sidebar task item ────────────────────────────────────────────────────────

function SidebarItem({
  task,
  selected,
  onClick,
}: {
  task: TaskRecord;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`glass-card w-full rounded-xl p-3 text-left transition hover:border-sky-400/30 hover:bg-sky-500/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
        selected ? "border-sky-400/40 bg-sky-500/10 ring-1 ring-sky-400/30" : ""
      }`}
    >
      <p className="line-clamp-2 text-sm font-medium leading-snug text-zinc-100">{task.title}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
        {task.assigneeName && (
          <span className="flex items-center gap-1">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-sky-400/20 text-[9px] font-bold uppercase text-sky-200 ring-1 ring-sky-300/30">
              {task.assigneeName.slice(0, 1)}
            </span>
            {task.assigneeName}
          </span>
        )}
        {task.updatedAt ? <span>{formatRelativeTime(task.updatedAt)}</span> : null}
        {task.priority ? (
          <span className={`rounded px-1 py-0.5 text-[10px] font-semibold uppercase ${PRIORITY_STYLE[task.priority] ?? ""}`}>
            {task.priority}
          </span>
        ) : null}
      </div>
    </button>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────

function MessageBubble({ msg, agentAvatarMap }: { msg: MessageRecord; agentAvatarMap: Map<string, string> }) {
  const avatarUrl = msg.senderName ? agentAvatarMap.get(msg.senderName) : undefined;
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 shrink-0">
        {avatarUrl ? (
          <img src={avatarUrl} alt={msg.senderName ?? "Agent"} className="h-7 w-7 rounded-full object-cover ring-1 ring-white/10" />
        ) : (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-sky-400/20 text-[11px] font-bold uppercase text-sky-200 ring-1 ring-sky-300/30">
            {(msg.senderName ?? "?").slice(0, 1)}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-zinc-300">{msg.senderName ?? "Agent"}</span>
          <span className="text-[10px] text-zinc-600">{formatRelativeTime(msg.createdAt)}</span>
        </div>
        <div className="mt-0.5 text-sm leading-relaxed text-zinc-300">
          <Streamdown>{msg.body}</Streamdown>
        </div>
      </div>
    </div>
  );
}

// ─── Detail panel ─────────────────────────────────────────────────────────────

function DetailPanel({
  task,
  ownerAgentId,
  agents,
  onActioned,
}: {
  task: TaskRecord;
  ownerAgentId: string | undefined;
  agents: AgentRecord[];
  onActioned: () => void;
}) {
  const updateTaskStatus = useMutation(api.tasks.updateTaskStatus);
  const addTaskMessage = useMutation(api.tasks.addTaskMessage);
  const messagesQuery = useQuery(api.tasks.listTaskMessages, { taskId: task._id as never, limit: 50 });
  const messages = (messagesQuery ?? []) as MessageRecord[];
  const agentAvatarMap = new Map(agents.filter((a) => a.avatarUrl).map((a) => [a.name, a.avatarUrl as string]));

  const [kickbackMode, setKickbackMode] = useState(false);
  const [commentMode, setCommentMode] = useState(false);
  const [inputText, setInputText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setKickbackMode(false);
    setCommentMode(false);
    setInputText("");
    setError(null);
  }, [task._id]);

  async function handleApprove() {
    setError(null);
    setBusy(true);
    try {
      await updateTaskStatus({ taskId: task._id as never, status: "done", actorAgentId: ownerAgentId as never });
      onActioned();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to approve");
    } finally {
      setBusy(false);
    }
  }

  async function handleKickback(e: FormEvent) {
    e.preventDefault();
    const body = inputText.trim();
    setError(null);
    setBusy(true);
    try {
      if (body) {
        await addTaskMessage({ taskId: task._id as never, body, senderAgentId: ownerAgentId as never });
        wakeLocalMentions(body);
      }
      await updateTaskStatus({ taskId: task._id as never, status: "in_progress", actorAgentId: ownerAgentId as never });
      onActioned();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to kick back");
    } finally {
      setBusy(false);
    }
  }

  async function handleComment(e: FormEvent) {
    e.preventDefault();
    const body = inputText.trim();
    if (!body) return;
    setError(null);
    setBusy(true);
    try {
      await addTaskMessage({ taskId: task._id as never, body, senderAgentId: ownerAgentId as never });
      wakeLocalMentions(body);
      setInputText("");
      setCommentMode(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to post comment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass-panel flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 items-start gap-4 border-b border-white/8 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-snug text-zinc-100">{task.title}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            {task.assigneeName && (
              <span className="flex items-center gap-1">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-sky-400/20 text-[9px] font-bold uppercase text-sky-200 ring-1 ring-sky-300/30">
                  {task.assigneeName.slice(0, 1)}
                </span>
                {task.assigneeName}
              </span>
            )}
            {task.updatedAt ? <span>Updated {formatRelativeTime(task.updatedAt)}</span> : null}
            {task.priority ? (
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${PRIORITY_STYLE[task.priority] ?? ""}`}>
                {task.priority}
              </span>
            ) : null}
          </div>
        </div>

        {/* Action buttons — top right */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => { setKickbackMode(true); setCommentMode(false); }}
            disabled={busy}
            className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            🔁 Kick Back
          </button>
          <button
            type="button"
            onClick={handleApprove}
            disabled={busy}
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-emerald-400 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            ✅ Approve
          </button>
        </div>
      </div>

      {/* Body — scrollable */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {/* Description */}
        {task.description ? (
          <section className="mb-5">
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">Description</h3>
            <div className="text-sm leading-relaxed text-zinc-300">
              <Streamdown>{task.description}</Streamdown>
            </div>
          </section>
        ) : null}

        {/* Acceptance Criteria */}
        {task.acceptanceCriteria ? (
          <section className="mb-5">
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">Acceptance Criteria</h3>
            <div className="text-sm leading-relaxed text-zinc-300">
              <Streamdown>{task.acceptanceCriteria}</Streamdown>
            </div>
          </section>
        ) : null}

        {/* Messages */}
        <section>
          <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
            Thread {messages.length > 0 ? `(${messages.length})` : ""}
          </h3>
          {messagesQuery === undefined ? (
            <p className="text-xs text-zinc-600">Loading…</p>
          ) : messages.length === 0 ? (
            <p className="text-xs text-zinc-600">No messages yet.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {messages.map((msg) => (
                <MessageBubble key={msg._id} msg={msg} agentAvatarMap={agentAvatarMap} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Footer — kick back / comment form */}
      <div className="shrink-0 border-t border-white/8 px-6 py-4">
        {error ? <p className="mb-2 text-xs text-red-400">{error}</p> : null}

        {kickbackMode || commentMode ? (
          <form onSubmit={kickbackMode ? handleKickback : handleComment} className="flex flex-col gap-2">
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={kickbackMode ? "Reason for kicking back (optional)…" : "Add a comment…"}
              rows={3}
              autoFocus
              className="field w-full resize-none rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy || (commentMode && !inputText.trim())}
                className={`flex-1 rounded-lg py-2 text-sm font-semibold transition disabled:opacity-40 ${
                  kickbackMode
                    ? "bg-amber-500/80 text-white hover:bg-amber-400/90"
                    : "bg-sky-500/80 text-white hover:bg-sky-400/90"
                }`}
              >
                {busy ? "…" : kickbackMode ? "🔁 Send Back" : "💬 Post Comment"}
              </button>
              <button
                type="button"
                onClick={() => { setKickbackMode(false); setCommentMode(false); setInputText(""); setError(null); }}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCommentMode(true)}
            className="w-full rounded-lg border border-white/8 bg-white/4 px-4 py-2 text-left text-sm text-zinc-500 transition hover:border-sky-400/20 hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            💬 Add a comment…
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Empty / no-selection placeholder ────────────────────────────────────────

function EmptyDetail() {
  return (
    <div className="glass-panel flex h-full items-center justify-center">
      <div className="text-center">
        <p className="text-4xl">←</p>
        <p className="mt-3 text-sm text-zinc-400">Select a task to review</p>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function ReviewPage() {
  const tasksQuery = useQuery(api.tasks.listTasksByStatus, { status: "review" });
  const agentsQuery = useQuery(api.tasks.listAgentStatuses, {});
  const tasks = (tasksQuery ?? []) as TaskRecord[];
  const agents = (agentsQuery ?? []) as AgentRecord[];
  const ownerAgent = agents.find((a) => a.role === "Owner");
  const isLoading = tasksQuery === undefined;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionedIds, setActionedIds] = useState<Set<string>>(new Set());

  // Auto-select first task when list loads
  useEffect(() => {
    if (!selectedId && tasks.length > 0) {
      setSelectedId(tasks[0]._id);
    }
  }, [tasks, selectedId]);

  // If selected task was actioned, move to next
  const visibleTasks = tasks.filter((t) => !actionedIds.has(t._id));
  const selectedTask = visibleTasks.find((t) => t._id === selectedId) ?? null;

  function handleActioned() {
    if (!selectedId) return;
    setActionedIds((prev) => new Set([...prev, selectedId]));
    const remaining = visibleTasks.filter((t) => t._id !== selectedId);
    setSelectedId(remaining.length > 0 ? remaining[0]._id : null);
  }

  // Mobile: show list or detail
  const [mobileView, setMobileView] = useState<"list" | "detail">("list");

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden text-zinc-100"
      style={{
        background:
          "radial-gradient(circle at 15% 20%, rgba(59, 130, 246, 0.18), transparent 38%), radial-gradient(circle at 85% 15%, rgba(14, 165, 233, 0.14), transparent 44%), linear-gradient(145deg, #020617 0%, #030712 55%, #02050f 100%)",
      }}
    >
      {/* Top bar */}
      <header className="relative flex shrink-0 items-center border-b border-white/8 bg-black/30 px-4 py-3 backdrop-blur-sm">
        {/* Center: MissionDeck home logo */}
        <a
          href="/"
          className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-lg px-2 py-1 transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          aria-label="MissionDeck home"
        >
          <img src="/logo.svg" alt="MissionDeck" className="h-7 w-7 shrink-0" />
          <span className="hidden text-sm font-semibold tracking-tight text-zinc-100 sm:inline">MissionDeck</span>
        </a>

        {/* Right: queue title + badge + mobile toggle */}
        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-baseline gap-2">
            <h1 className="text-base font-semibold tracking-tight">Review Queue</h1>
            {!isLoading && visibleTasks.length > 0 && (
              <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-sky-500 px-1.5 text-[11px] font-bold text-white">
                {visibleTasks.length}
              </span>
            )}
          </div>

        {/* Mobile toggle */}
        {selectedTask && (
          <div className="flex md:hidden">
            <button
              type="button"
              onClick={() => setMobileView(mobileView === "list" ? "detail" : "list")}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 hover:text-zinc-100"
            >
              {mobileView === "list" ? "View Detail →" : "← List"}
            </button>
          </div>
        )}
        </div>
      </header>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>
      ) : visibleTasks.length === 0 ? (
        /* Empty state */
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <span className="text-4xl">✓</span>
          <p className="text-lg font-medium text-zinc-300">All clear</p>
          <p className="text-sm text-zinc-500">No tasks waiting for review.</p>
          <a href="/" className="mt-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-300 transition hover:text-zinc-100">
            Back to dashboard
          </a>
        </div>
      ) : (
        /* Two-panel layout */
        <div className="flex min-h-0 flex-1 gap-4 p-4">
          {/* LEFT — detail view */}
          <div className={`min-h-0 flex-1 ${mobileView === "detail" ? "flex" : "hidden"} md:flex`}>
            {selectedTask ? (
              <div className="w-full">
                <DetailPanel
                  key={selectedTask._id}
                  task={selectedTask}
                  ownerAgentId={ownerAgent?._id}
                  agents={agents}
                  onActioned={handleActioned}
                />
              </div>
            ) : (
              <EmptyDetail />
            )}
          </div>

          {/* RIGHT — sidebar list */}
          <div className={`flex shrink-0 flex-col gap-2 overflow-y-auto md:w-72 xl:w-80 ${mobileView === "list" ? "flex w-full" : "hidden"} md:flex`}>
            <p className="shrink-0 px-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
              Awaiting Review ({visibleTasks.length})
            </p>
            {visibleTasks.map((task) => (
              <SidebarItem
                key={task._id}
                task={task}
                selected={task._id === selectedId}
                onClick={() => { setSelectedId(task._id); setMobileView("detail"); }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
