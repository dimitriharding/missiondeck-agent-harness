"use client";

export function SetupWizard() {
  const apiUrl = typeof window !== "undefined" ? `${window.location.origin}/api` : "http://localhost:3100/api";

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-lg rounded-xl border border-[var(--card-border)] bg-[var(--card)] p-8">
        <h1 className="mb-2 text-2xl font-bold">Welcome to MissionDeck</h1>
        <p className="mb-6 text-sm text-[var(--muted)]">
          Your agent management dashboard is running. Connect an AI agent to get started.
        </p>

        <div className="mb-6 space-y-4">
          <div>
            <h3 className="mb-1 text-sm font-semibold">1. Seed demo data (optional)</h3>
            <code className="block rounded bg-black/40 px-3 py-2 text-xs">
              npx convex run seed:seedDemo
            </code>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-semibold">2. Give your agent these settings</h3>
            <code className="block rounded bg-black/40 px-3 py-2 text-xs">
              MISSIONDECK_URL={apiUrl}
              <br />
              MISSIONDECK_API_KEY=your-key-from-.env.local
            </code>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-semibold">3. Register via API</h3>
            <code className="block rounded bg-black/40 px-3 py-2 text-xs leading-relaxed">
              curl -X POST {apiUrl}/agents/register \<br />
              {"  "}-H &quot;Content-Type: application/json&quot; \<br />
              {"  "}-H &quot;Authorization: Bearer YOUR_KEY&quot; \<br />
              {"  "}-d {`'{"name":"MyAgent","role":"Assistant"}'`}
            </code>
          </div>
        </div>

        <p className="text-xs text-[var(--muted)]">
          Once an agent registers, this page will show the task board. See{" "}
          <span className="text-[var(--accent)]">docs/api-reference.md</span> for all endpoints.
        </p>
      </div>
    </div>
  );
}
