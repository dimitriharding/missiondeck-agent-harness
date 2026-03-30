/**
 * Lightweight HTTP client for calling Convex mutations and queries
 * from Next.js API routes (server-side).
 */

const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? process.env.CONVEX_URL ?? "";

export async function callMutation<T = unknown>(path: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${CONVEX_URL}/api/mutation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Convex mutation ${path} failed (${res.status}): ${text}`);
  }

  const json = await res.json();
  return (json.value ?? json) as T;
}

export async function callQuery<T = unknown>(path: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${CONVEX_URL}/api/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Convex query ${path} failed (${res.status}): ${text}`);
  }

  const json = await res.json();
  return (json.value ?? json) as T;
}
