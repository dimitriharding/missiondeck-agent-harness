"use client";

import { useState, useEffect } from "react";

interface SecretEntry {
  key: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export function SecretsManager() {
  const [secrets, setSecrets] = useState<SecretEntry[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [loading, setLoading] = useState(true);

  async function fetchSecrets() {
    try {
      const res = await fetch("/api/secrets");
      if (res.ok) setSecrets(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchSecrets(); }, []);

  async function handleAdd() {
    if (!newKey || !newValue) return;
    await fetch("/api/secrets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: newKey, value: newValue, description: newDesc || undefined }),
    });
    setNewKey("");
    setNewValue("");
    setNewDesc("");
    setShowAdd(false);
    fetchSecrets();
  }

  async function handleDelete(key: string) {
    await fetch(`/api/secrets/${encodeURIComponent(key)}`, { method: "DELETE" });
    fetchSecrets();
  }

  if (loading) return <div className="text-sm text-[var(--muted)]">Loading secrets...</div>;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Secrets</h3>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="rounded bg-[var(--accent)] px-3 py-1 text-xs text-white hover:bg-[var(--accent-hover)]"
        >
          {showAdd ? "Cancel" : "Add Secret"}
        </button>
      </div>

      {showAdd && (
        <div className="mb-4 space-y-2 rounded-lg border border-[var(--card-border)] bg-[var(--card)] p-3">
          <input
            className="w-full rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-sm outline-none"
            placeholder="Key (e.g. OPENAI_API_KEY)"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
          />
          <input
            className="w-full rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-sm outline-none"
            placeholder="Value"
            type="password"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
          />
          <input
            className="w-full rounded border border-[var(--card-border)] bg-black/30 px-2 py-1 text-sm outline-none"
            placeholder="Description (optional)"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
          />
          <button
            onClick={handleAdd}
            className="rounded bg-[var(--accent)] px-3 py-1 text-xs text-white hover:bg-[var(--accent-hover)]"
          >
            Save
          </button>
        </div>
      )}

      <div className="space-y-1">
        {secrets.map((s) => (
          <div
            key={s.key}
            className="flex items-center justify-between rounded-lg border border-[var(--card-border)] bg-[var(--card)] px-3 py-2"
          >
            <div>
              <div className="text-sm font-mono">{s.key}</div>
              {s.description && <div className="text-xs text-[var(--muted)]">{s.description}</div>}
            </div>
            <button
              onClick={() => handleDelete(s.key)}
              className="text-xs text-red-400 hover:text-red-300"
            >
              Delete
            </button>
          </div>
        ))}
        {secrets.length === 0 && (
          <div className="text-xs text-[var(--muted)]">No secrets stored yet.</div>
        )}
      </div>
    </div>
  );
}
