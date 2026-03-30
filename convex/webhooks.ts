import { v } from "convex/values";
import { mutation, query, internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";

// --- Subscription CRUD ---

export const subscribe = mutation({
  args: {
    agentId: v.id("agents"),
    url: v.string(),
    events: v.array(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("webhookSubscriptions", {
      agentId: args.agentId,
      url: args.url,
      events: args.events,
      secret: args.secret,
      enabled: true,
      createdAt: Date.now(),
    });
    return { id };
  },
});

export const listSubscriptions = query({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("webhookSubscriptions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
  },
});

export const deleteSubscription = mutation({
  args: { subscriptionId: v.id("webhookSubscriptions") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.subscriptionId);
    return { status: "deleted" };
  },
});

// --- Webhook Dispatch ---

/**
 * Internal action: deliver a webhook event to all matching subscriptions for an agent.
 */
export const dispatchEvent = internalAction({
  args: {
    agentId: v.string(),
    event: v.string(),
    payload: v.any(),
  },
  handler: async (ctx, args) => {
    // Query subscriptions for this agent
    const subs = await ctx.runQuery(internal.webhooks.listSubscriptionsInternal, {
      agentId: args.agentId as never,
    });

    for (const sub of subs) {
      if (!sub.enabled || !sub.events.includes(args.event)) continue;

      const body = JSON.stringify({
        event: args.event,
        timestamp: Date.now(),
        data: args.payload,
      });

      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };

        // HMAC signing if secret is set
        if (sub.secret) {
          const encoder = new TextEncoder();
          const key = await crypto.subtle.importKey(
            "raw",
            encoder.encode(sub.secret),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"],
          );
          const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
          headers["x-missiondeck-signature"] = `sha256=${Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
        }

        const res = await fetch(sub.url, { method: "POST", headers, body });
        if (!res.ok) {
          console.error(`Webhook delivery failed (${sub.url}): ${res.status}`);
        }
      } catch (err) {
        console.error(`Webhook delivery error (${sub.url}): ${err}`);
      }
    }
  },
});

/**
 * Internal query used by dispatchEvent (internal actions can't use ctx.db directly).
 */
export const listSubscriptionsInternal = internalQuery({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("webhookSubscriptions")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .collect();
  },
});
