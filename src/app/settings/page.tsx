"use client";

import { SecretsManager } from "@/components/SecretsManager";
import { AgentFilesBrowser } from "@/components/AgentFilesBrowser";

export default function SettingsPage() {
  const apiUrl = typeof window !== "undefined" ? `${window.location.origin}/api` : "http://localhost:3100/api";

  return (
    <div className="min-h-screen p-6">
      <header className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Settings</h1>
          <p className="text-sm text-[var(--muted)]">Manage secrets, agent files, and configuration</p>
        </div>
        <a
          href="/"
          className="rounded-lg border border-[var(--card-border)] px-3 py-1.5 text-sm hover:border-[var(--accent)]"
        >
          Back to Board
        </a>
      </header>

      {/* API Info */}
      <div className="mb-8 rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-5">
        <h3 className="mb-2 text-sm font-semibold">API Configuration</h3>
        <div className="space-y-1 text-sm">
          <div>
            <span className="text-[var(--muted)]">API URL: </span>
            <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-xs">{apiUrl}</code>
          </div>
          <div>
            <span className="text-[var(--muted)]">Auth: </span>
            <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-xs">
              Authorization: Bearer &lt;MISSIONDECK_API_KEY&gt;
            </code>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Secrets */}
        <div className="rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-5">
          <SecretsManager />
        </div>

        {/* Agent Files */}
        <div className="rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-5">
          <AgentFilesBrowser />
        </div>
      </div>
    </div>
  );
}
