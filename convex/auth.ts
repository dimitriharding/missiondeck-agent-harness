import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Generate a new API key for an agent.
 * Returns the plaintext key ONCE — only the hash is stored.
 */
export const generateKey = mutation({
  args: {
    agentId: v.id("agents"),
    label: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) throw new Error("Agent not found");

    // Generate a random key (32 hex chars)
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const plaintext = `mdk_${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;

    // Store the SHA-256 hash
    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(plaintext));
    const keyHash = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const keyId = await ctx.db.insert("agentApiKeys", {
      agentId: args.agentId,
      keyHash,
      label: args.label ?? "primary",
      createdAt: Date.now(),
    });

    return { keyId, key: plaintext, agentId: args.agentId, label: args.label ?? "primary" };
  },
});

/**
 * Look up an agent by their API key hash.
 * Returns the agent ID if found, null otherwise.
 */
export const resolveKeyHash = query({
  args: { keyHash: v.string() },
  handler: async (ctx, args) => {
    const record = await ctx.db
      .query("agentApiKeys")
      .withIndex("by_keyHash", (q) => q.eq("keyHash", args.keyHash))
      .first();

    if (!record) return null;
    return { agentId: record.agentId, keyId: record._id };
  },
});

/**
 * List all API keys for an agent (hashes only, never plaintext).
 */
export const listKeys = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("agentApiKeys")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
  },
});

/**
 * Revoke an API key.
 */
export const revokeKey = mutation({
  args: { keyId: v.id("agentApiKeys") },
  handler: async (ctx, args) => {
    const key = await ctx.db.get(args.keyId);
    if (!key) throw new Error("Key not found");
    await ctx.db.delete(args.keyId);
    return { status: "revoked" };
  },
});

/**
 * Update lastUsedAt on a key (fire-and-forget tracking).
 */
export const touchKey = mutation({
  args: { keyId: v.id("agentApiKeys") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.keyId, { lastUsedAt: Date.now() });
  },
});
