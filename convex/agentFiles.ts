import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const upsertFile = mutation({
  args: {
    agent: v.string(),
    path: v.string(),
    content: v.string(),
    contentHash: v.string(),
    updatedBy: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("agentFiles")
      .withIndex("by_agent_path", (q) => q.eq("agent", args.agent).eq("path", args.path))
      .unique();

    const now = Date.now();

    if (existing) {
      if (existing.contentHash === args.contentHash) {
        return { status: "unchanged", id: existing._id };
      }
      await ctx.db.patch(existing._id, {
        content: args.content,
        contentHash: args.contentHash,
        updatedBy: args.updatedBy,
        updatedAt: now,
      });
      return { status: "updated", id: existing._id };
    }

    const id = await ctx.db.insert("agentFiles", {
      agent: args.agent,
      path: args.path,
      content: args.content,
      contentHash: args.contentHash,
      updatedBy: args.updatedBy,
      updatedAt: now,
      createdAt: now,
    });
    return { status: "created", id };
  },
});

export const deleteFile = mutation({
  args: { agent: v.string(), path: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("agentFiles")
      .withIndex("by_agent_path", (q) => q.eq("agent", args.agent).eq("path", args.path))
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      return { status: "deleted" };
    }
    return { status: "not_found" };
  },
});

export const listAgentFiles = query({
  args: { agent: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("agentFiles")
      .withIndex("by_agent", (q) => q.eq("agent", args.agent))
      .collect();
  },
});

export const getFile = query({
  args: { agent: v.string(), path: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("agentFiles")
      .withIndex("by_agent_path", (q) => q.eq("agent", args.agent).eq("path", args.path))
      .unique();
  },
});

export const listAllFiles = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("agentFiles").collect();
  },
});
