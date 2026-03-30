"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";

interface TaskDrawerProps {
  taskId: string;
  onClose: () => void;
}

const STATUS_OPTIONS = ["inbox", "assigned", "in_progress", "review", "done"] as const;
const PRIORITY_OPTIONS = ["low", "medium", "high"] as const;

export function TaskDrawer({ taskId, onClose }: TaskDrawerProps) {
  const task = useQuery(api.tasks.getTaskById, { taskId: taskId as Id<"tasks"> });
  const messages = useQuery(api.tasks.listTaskMessages, { taskId: taskId as Id<"tasks"> });
  const subtasks = useQuery(api.tasks.listSubtasks, { parentTaskId: taskId as Id<"tasks"> });
  const agents = useQuery(api.tasks.listAgentStatuses);

  const updateStatus = useMutation(api.tasks.updateTaskStatus);
  const updateDetails = useMutation(api.tasks.updateTaskDetails);
  const addComment = useMutation(api.tasks.addTaskMessage);

  const [comment, setComment] = useState("");

  if (!task) {
    return (
      <div className="fixed inset-y-0 right-0 z-50 w-[420px] border-l border-[var(--card-border)] bg-[var(--bg)] p-6">
        <div className="text-sm text-[var(--muted)]">Loading...</div>
      </div>
    );
  }

  async function handleStatusChange(status: string) {
    await updateStatus({ taskId: taskId as Id<"tasks">, status: status as typeof STATUS_OPTIONS[number] });
  }

  async function handlePriorityChange(priority: string) {
    await updateDetails({ taskId: taskId as Id<"tasks">, priority: priority as typeof PRIORITY_OPTIONS[number] });
  }

  async function handleComment() {
    if (!comment.trim()) return;
    await addComment({ taskId: taskId as Id<"tasks">, body: comment.trim() });
    setComment("");
  }

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed inset-y-0 right-0 z-50 flex w-[420px] flex-col border-l border-[var(--card-border)] bg-[var(--bg)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--card-border)] px-5 py-4">
          <h2 className="text-lg font-semibold">{task.title}</h2>
          <button onClick={onClose} className="text-[var(--muted)] hover:text-[var(--fg)]">
            &times;
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Status & Priority */}
          <div className="mb-4 flex gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--muted)]">Status</label>
              <select
                className="rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-xs"
                value={task.status}
                onChange={(e) => handleStatusChange(e.target.value)}
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s.replace("_", " ")}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--muted)]">Priority</label>
              <select
                className="rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-xs"
                value={task.priority}
                onChange={(e) => handlePriorityChange(e.target.value)}
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--muted)]">Assignee</label>
              <select
                className="rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-xs"
                value={task.assigneeId ?? ""}
                onChange={(e) =>
                  updateDetails({
                    taskId: taskId as Id<"tasks">,
                    assigneeId: (e.target.value || null) as Id<"agents"> | null,
                  })
                }
              >
                <option value="">Unassigned</option>
                {agents?.map((a) => (
                  <option key={a._id} value={a._id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          {task.description && (
            <div className="mb-4">
              <label className="mb-1 block text-xs text-[var(--muted)]">Description</label>
              <p className="text-sm">{task.description}</p>
            </div>
          )}

          {/* Subtasks */}
          {subtasks && subtasks.length > 0 && (
            <div className="mb-4">
              <label className="mb-1 block text-xs text-[var(--muted)]">Subtasks ({subtasks.length})</label>
              <div className="space-y-1">
                {subtasks.map((st) => st && (
                  <div key={st._id} className="flex items-center gap-2 rounded border border-[var(--card-border)] px-2 py-1 text-xs">
                    <span className={st.status === "done" ? "line-through text-[var(--muted)]" : ""}>
                      {st.title}
                    </span>
                    <span className="ml-auto text-[var(--muted)]">{st.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Comments */}
          <div className="mb-4">
            <label className="mb-2 block text-xs text-[var(--muted)]">
              Comments ({messages?.length ?? 0})
            </label>
            <div className="space-y-2">
              {messages?.map((msg) => (
                <div key={msg._id} className="rounded-lg bg-[var(--card)] px-3 py-2">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    <span>{msg.senderName ?? "Human"}</span>
                    <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <p className="mt-0.5 text-sm">{msg.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Comment input */}
        <div className="border-t border-[var(--card-border)] p-4">
          <div className="flex gap-2">
            <input
              className="flex-1 rounded-lg border border-[var(--card-border)] bg-black/30 px-3 py-2 text-sm placeholder-[var(--muted)] outline-none focus:border-[var(--accent)]"
              placeholder="Add a comment..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleComment()}
            />
            <button
              onClick={handleComment}
              className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm text-white hover:bg-[var(--accent-hover)]"
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
