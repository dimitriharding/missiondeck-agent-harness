"use client";

import { ConvexProvider } from "convex/react";

import { getConvexClient } from "@/lib/convexClient";

export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  const client = getConvexClient();

  if (!client) {
    return <>{children}</>;
  }

  return <ConvexProvider client={client}>{children}</ConvexProvider>;
}
