"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("MissionDeck route error:", error);
  }, [error]);

  return (
    <main className="min-h-screen w-full px-5 py-10 text-zinc-100 xl:px-8 2xl:px-10">
      <section className="glass-panel mx-auto max-w-2xl p-6">
        <p className="text-[11px] uppercase tracking-[0.16em] text-zinc-400">System Recovery</p>
        <h1 className="mt-2 text-2xl font-semibold text-zinc-100">Something went wrong</h1>
        <p className="mt-2 text-sm text-zinc-300">
          MissionDeck hit an unexpected error while rendering this view. You can retry immediately.
        </p>

        {error?.message ? (
          <pre className="mt-4 overflow-x-auto rounded-lg border border-rose-300/25 bg-rose-500/10 p-3 text-xs text-rose-100">
            {error.message}
          </pre>
        ) : null}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-black/60"
          >
            Retry
          </button>
        </div>
      </section>
    </main>
  );
}
