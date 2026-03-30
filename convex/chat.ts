import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const getActiveConversation = query({
  args: { channel: v.optional(v.string()), agent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const channel = args.channel ?? "web";
    const agent = args.agent?.toLowerCase();
    const conversations = await ctx.db
      .query("conversations")
      .withIndex("by_channel_agent", (q) =>
        q.eq("channel", channel).eq("agent", agent ?? "default"),
      )
      .order("desc")
      .take(1);
    return conversations[0] ?? null;
  },
});

export const listChatMessages = query({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const messages = await ctx.db
      .query("chatMessages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", args.conversationId))
      .collect();
    return messages.sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const createConversation = mutation({
  args: { channel: v.optional(v.string()), agent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("conversations", {
      channel: args.channel ?? "web",
      agent: args.agent?.toLowerCase() ?? "default",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const sendChatMessage = mutation({
  args: {
    conversationId: v.id("conversations"),
    role: v.union(v.literal("user"), v.literal("assistant"), v.literal("system")),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) throw new Error("Conversation not found");

    const now = Date.now();
    const messageId = await ctx.db.insert("chatMessages", {
      conversationId: args.conversationId,
      role: args.role,
      body: args.body,
      channel: conversation.channel,
      createdAt: now,
    });

    await ctx.db.patch(args.conversationId, { lastMessageAt: now, updatedAt: now });
    return messageId;
  },
});

export const resetConversation = mutation({
  args: { conversationId: v.id("conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) throw new Error("Conversation not found");

    await ctx.db.patch(args.conversationId, { updatedAt: Date.now() });
    await ctx.db.insert("chatMessages", {
      conversationId: args.conversationId,
      role: "system",
      body: "context_reset",
      channel: conversation.channel,
      createdAt: Date.now(),
    });
  },
});
