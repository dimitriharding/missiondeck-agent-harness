import { NextRequest, NextResponse } from "next/server";

const API_KEY = process.env.MISSIONDECK_API_KEY;

/**
 * Validate bearer token auth. Returns null if valid, or an error response if invalid.
 * If MISSIONDECK_API_KEY is not set, all requests are allowed (dev mode).
 */
export function authenticate(req: NextRequest): NextResponse | null {
  if (!API_KEY) return null; // No key configured = open access (dev mode)

  const auth = req.headers.get("authorization");
  if (!auth || auth !== `Bearer ${API_KEY}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
}
