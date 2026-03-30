"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useState } from "react";

export function AgentFilesBrowser() {
  const agents = useQuery(api.tasks.listAgentStatuses);
  const [selectedAgent, setSelectedAgent] = useState<string>("");
  const files = useQuery(
    api.agentFiles.listAgentFiles,
    selectedAgent ? { agent: selectedAgent } : "skip",
  );

  const [editingFile, setEditingFile] = useState<{ path: string; content: string } | null>(null);
  const [showNewFile, setShowNewFile] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [newContent, setNewContent] = useState("");

  const upsertFile = useMutation(api.agentFiles.upsertFile);

  async function handleSave(path: string, content: string) {
    if (!selectedAgent) return;
    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(content));
    const contentHash = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    await upsertFile({
      agent: selectedAgent,
      path,
      content,
      contentHash,
      updatedBy: "dashboard",
    });
    setEditingFile(null);
  }

  async function handleCreateFile() {
    if (!newPath || !selectedAgent) return;
    await handleSave(newPath, newContent);
    setNewPath("");
    setNewContent("");
    setShowNewFile(false);
  }

  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <h3 className="text-sm font-semibold">Agent Files</h3>
        <select
          className="rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-xs"
          value={selectedAgent}
          onChange={(e) => { setSelectedAgent(e.target.value); setEditingFile(null); }}
        >
          <option value="">Select agent...</option>
          {agents?.map((a) => (
            <option key={a._id} value={a.name.toLowerCase()}>{a.name}</option>
          ))}
        </select>
        {selectedAgent && (
          <button
            onClick={() => setShowNewFile(!showNewFile)}
            className="rounded bg-[var(--accent)] px-2 py-1 text-xs text-white hover:bg-[var(--accent-hover)]"
          >
            {showNewFile ? "Cancel" : "New File"}
          </button>
        )}
      </div>

      {showNewFile && (
        <div className="mb-4 space-y-2 rounded-lg border border-[var(--card-border)] bg-[var(--card)] p-3">
          <input
            className="w-full rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-sm outline-none"
            placeholder="File path (e.g. SOUL.md)"
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
          />
          <textarea
            className="h-32 w-full rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 font-mono text-xs outline-none"
            placeholder="File content..."
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
          />
          <button
            onClick={handleCreateFile}
            className="rounded bg-[var(--accent)] px-3 py-1 text-xs text-white hover:bg-[var(--accent-hover)]"
          >
            Create
          </button>
        </div>
      )}

      {!selectedAgent && (
        <div className="text-xs text-[var(--muted)]">Select an agent to view their files.</div>
      )}

      {files && (
        <div className="space-y-1">
          {files.map((f) => (
            <div key={f._id}>
              <div
                className="flex cursor-pointer items-center justify-between rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-3 py-2 hover:border-[var(--accent)]"
                onClick={() =>
                  setEditingFile(editingFile?.path === f.path ? null : { path: f.path, content: f.content })
                }
              >
                <span className="font-mono text-sm">{f.path}</span>
                <span className="text-xs text-[var(--muted)]">
                  {new Date(f.updatedAt).toLocaleDateString()}
                </span>
              </div>
              {editingFile && editingFile.path === f.path && (
                <div className="mt-1 rounded-lg border border-[var(--card-border)] bg-[var(--card)] p-3">
                  <textarea
                    className="h-48 w-full rounded border border-[var(--card-border)] bg-black/30 p-2 font-mono text-xs outline-none"
                    value={editingFile.content}
                    onChange={(e) => setEditingFile({ path: editingFile.path, content: e.target.value })}
                  />
                  <button
                    onClick={() => handleSave(editingFile.path, editingFile.content)}
                    className="mt-2 rounded bg-[var(--accent)] px-3 py-1 text-xs text-white hover:bg-[var(--accent-hover)]"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          ))}
          {files.length === 0 && (
            <div className="text-xs text-[var(--muted)]">No files for this agent.</div>
          )}
        </div>
      )}
    </div>
  );
}
