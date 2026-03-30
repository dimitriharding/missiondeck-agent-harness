import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const trackAgentUsage = mutation({
  args: {
    agent: v.string(),
    channel: v.string(),
    heartbeatName: v.optional(v.string()),
    sessionId: v.optional(v.string()),
    inputTokens: v.number(),
    outputTokens: v.number(),
    cacheReadTokens: v.number(),
    cacheCreationTokens: v.number(),
    totalCostUsd: v.number(),
    durationMs: v.number(),
    numTurns: v.number(),
    modelBreakdown: v.optional(v.string()),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("agentUsage", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const getUsageSummary = query({
  args: {
    hours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const hours = args.hours ?? 24;
    const since = Date.now() - hours * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("agentUsage")
      .withIndex("by_createdAt", (q) => q.gte("createdAt", since))
      .collect();

    const totals = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      totalCostUsd: 0,
      transactions: rows.length,
    };

    const byAgent: Record<string, { inputTokens: number; outputTokens: number; totalCostUsd: number; transactions: number }> = {};
    const byChannel: Record<string, { inputTokens: number; outputTokens: number; totalCostUsd: number; transactions: number }> = {};

    for (const row of rows) {
      totals.inputTokens += row.inputTokens;
      totals.outputTokens += row.outputTokens;
      totals.cacheReadTokens += row.cacheReadTokens;
      totals.cacheCreationTokens += row.cacheCreationTokens;
      totals.totalCostUsd += row.totalCostUsd;

      if (!byAgent[row.agent]) {
        byAgent[row.agent] = { inputTokens: 0, outputTokens: 0, totalCostUsd: 0, transactions: 0 };
      }
      byAgent[row.agent].inputTokens += row.inputTokens;
      byAgent[row.agent].outputTokens += row.outputTokens;
      byAgent[row.agent].totalCostUsd += row.totalCostUsd;
      byAgent[row.agent].transactions += 1;

      if (!byChannel[row.channel]) {
        byChannel[row.channel] = { inputTokens: 0, outputTokens: 0, totalCostUsd: 0, transactions: 0 };
      }
      byChannel[row.channel].inputTokens += row.inputTokens;
      byChannel[row.channel].outputTokens += row.outputTokens;
      byChannel[row.channel].totalCostUsd += row.totalCostUsd;
      byChannel[row.channel].transactions += 1;
    }

    return { hours, totals, byAgent, byChannel };
  },
});

export const listRecentUsage = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 50;
    return await ctx.db
      .query("agentUsage")
      .withIndex("by_createdAt")
      .order("desc")
      .take(limit);
  },
});
