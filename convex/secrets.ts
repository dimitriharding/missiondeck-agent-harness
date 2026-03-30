import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const listSecrets = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("secrets").order("asc").collect();
  },
});

export const getSecret = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    return await ctx.db
      .query("secrets")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
  },
});

export const upsertSecret = mutation({
  args: {
    key: v.string(),
    encryptedValue: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, { key, encryptedValue, description }) => {
    const existing = await ctx.db
      .query("secrets")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();

    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, { encryptedValue, description, updatedAt: now });
      return { status: "updated", id: existing._id };
    }

    const id = await ctx.db.insert("secrets", {
      key,
      encryptedValue,
      description,
      updatedAt: now,
      createdAt: now,
    });
    return { status: "created", id };
  },
});

export const deleteSecret = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const existing = await ctx.db
      .query("secrets")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();

    if (!existing) return { status: "not_found" };
    await ctx.db.delete(existing._id);
    return { status: "deleted" };
  },
});
