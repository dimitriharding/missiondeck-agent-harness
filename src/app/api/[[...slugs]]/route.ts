import { Elysia, t } from "elysia";
import { callMutation, callQuery } from "@/lib/convex-http";
import { encrypt } from "@/lib/crypto";

// ---------- Auth middleware ----------
// Supports both global MISSIONDECK_API_KEY and per-agent keys (mdk_...)

const GLOBAL_API_KEY = process.env.MISSIONDECK_API_KEY;

type AuthResult = { agentId?: string } | undefined;

async function authGuard(headers: Record<string, string | undefined>): Promise<AuthResult> {
  if (!GLOBAL_API_KEY) return undefined; // dev mode — open access

  const auth = headers.authorization;
  if (!auth) throw new Error("Unauthorized");

  const token = auth.replace("Bearer ", "");

  // Check global key first
  if (token === GLOBAL_API_KEY) return undefined;

  // Try per-agent key (mdk_...)
  if (token.startsWith("mdk_")) {
    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoder.encode(token));
    const keyHash = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const result = await callQuery<{ agentId: string; keyId: string } | null>(
      "auth:resolveKeyHash",
      { keyHash },
    );

    if (result) {
      // Fire-and-forget: update lastUsedAt
      callMutation("auth:touchKey", { keyId: result.keyId }).catch(() => {});
      return { agentId: result.agentId };
    }
  }

  throw new Error("Unauthorized");
}

// ---------- Elysia App ----------

const app = new Elysia({ prefix: "/api" })
  .onError(({ error }) => {
    const msg = "message" in error ? (error as { message: string }).message : String(error);
    if (msg === "Unauthorized") {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  })

  // ---------- Health ----------

  .get("/health", () => ({ ok: true, uptime: process.uptime() }))

  // ---------- Agents ----------

  .get("/agents", async ({ headers }) => {
    await authGuard(headers);
    return await callQuery("tasks:listAgentStatuses");
  })

  .post(
    "/agents/register",
    async ({ headers, body }) => {
      await authGuard(headers);
      const agentId = await callMutation<string>("tasks:upsertAgentStatus", {
        name: body.name,
        role: body.role ?? "agent",
        status: "online",
        webhookUrl: body.webhookUrl,
      });
      const agent = await callQuery("tasks:getAgentByName", { name: body.name });
      return { id: agentId, ...(agent as object) };
    },
    {
      body: t.Object({
        name: t.String(),
        role: t.Optional(t.String()),
        webhookUrl: t.Optional(t.String()),
      }),
    },
  )

  .post(
    "/agents/:name/heartbeat",
    async ({ headers, params, body }) => {
      await authGuard(headers);
      const agent = await callQuery<{ name: string } | null>("tasks:getAgentByName", { name: params.name });
      const agentName = agent?.name ?? params.name;
      await callMutation("tasks:upsertAgentStatus", {
        name: agentName,
        status: body?.status ?? "online",
      });
      return { ok: true };
    },
    {
      body: t.Optional(
        t.Object({ status: t.Optional(t.String()) }),
      ),
    },
  )

  // ---------- Triage ----------
  // A lightweight endpoint that agents call with a cheap/fast model (e.g. Haiku)
  // to check if there's pending work before spinning up a full agent session.

  .post(
    "/triage",
    async ({ headers, body }) => {
      await authGuard(headers);

      const checks: Record<string, unknown> = {};

      // 1. Check for assigned tasks
      if (body.agentName) {
        const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", {
          name: body.agentName,
        });

        if (agent) {
          const assignedTasks = await callQuery<unknown[]>("tasks:listTasksByStatus", { status: "assigned" });
          const myTasks = (assignedTasks as Array<{ assigneeId?: string }>).filter(
            (t) => t.assigneeId === agent._id,
          );
          checks.assignedTasks = myTasks.length;

          // 2. Check for unread notifications
          const notifications = await callQuery<Array<{ agentId: string; readAt?: number }>>(
            "tasks:listRecentNotifications",
            { limit: 50 },
          );
          const unread = notifications.filter((n) => n.agentId === agent._id && !n.readAt);
          checks.unreadNotifications = unread.length;

          // 3. Check for new chat messages
          const conversation = await callQuery<{ _id: string; lastMessageAt?: number } | null>(
            "chat:getActiveConversation",
            { agent: body.agentName },
          );
          if (conversation?.lastMessageAt) {
            const messages = await callQuery<Array<{ role: string; createdAt: number }>>(
              "chat:listChatMessages",
              { conversationId: conversation._id },
            );
            // Check if last message is from user (human) — means agent should respond
            const lastMsg = messages[messages.length - 1];
            checks.pendingChatReply = lastMsg?.role === "user";
          } else {
            checks.pendingChatReply = false;
          }
        }
      }

      // Include any custom checks the agent wants
      if (body.includeInboxCount) {
        const inboxTasks = await callQuery<unknown[]>("tasks:listTasksByStatus", { status: "inbox" });
        checks.inboxCount = (inboxTasks as unknown[]).length;
      }

      // Determine if there's work to do
      const hasWork =
        (checks.assignedTasks as number) > 0 ||
        (checks.unreadNotifications as number) > 0 ||
        checks.pendingChatReply === true;

      return {
        shouldWake: hasWork,
        checks,
        summary: hasWork
          ? `${checks.assignedTasks} assigned task(s), ${checks.unreadNotifications} notification(s)${checks.pendingChatReply ? ", pending chat reply" : ""}`
          : "HEARTBEAT_OK",
      };
    },
    {
      body: t.Object({
        agentName: t.Optional(t.String()),
        includeInboxCount: t.Optional(t.Boolean()),
      }),
    },
  )

  // ---------- Tasks ----------

  .get("/tasks", async ({ headers, query }) => {
    await authGuard(headers);

    let tasks: unknown[];
    if (query.status) {
      tasks = await callQuery<unknown[]>("tasks:listTasksByStatus", { status: query.status });
    } else {
      tasks = await callQuery<unknown[]>("tasks:listAllTasks");
    }

    if (query.assignee) {
      const norm = query.assignee.toLowerCase();
      tasks = (tasks as Array<{ assigneeName?: string }>).filter(
        (t) => t.assigneeName?.toLowerCase() === norm,
      );
    }

    return tasks;
  })

  .post(
    "/tasks",
    async ({ headers, body }) => {
      await authGuard(headers);

      let assigneeId: string | undefined;
      let actorAgentId: string | undefined;

      if (body.assigneeAgentName) {
        const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.assigneeAgentName });
        if (agent) assigneeId = agent._id;
      }
      if (body.actorAgentName) {
        const actor = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.actorAgentName });
        if (actor) actorAgentId = actor._id;
      }

      const taskId = await callMutation<string>("tasks:createTask", {
        title: body.title,
        description: body.description,
        priority: body.priority ?? "medium",
        status: body.status ?? "inbox",
        assigneeId,
        actorAgentId,
        dueAt: body.dueAt,
      });

      return { id: taskId, title: body.title, status: body.status ?? "inbox" };
    },
    {
      body: t.Object({
        title: t.String(),
        description: t.Optional(t.String()),
        priority: t.Optional(t.String()),
        status: t.Optional(t.String()),
        assigneeAgentName: t.Optional(t.String()),
        actorAgentName: t.Optional(t.String()),
        dueAt: t.Optional(t.Number()),
      }),
    },
  )

  .get("/tasks/:id", async ({ headers, params }) => {
    await authGuard(headers);
    const task = await callQuery("tasks:getTaskById", { taskId: params.id });
    if (!task) throw new Error("Task not found");
    const messages = await callQuery("tasks:listTaskMessages", { taskId: params.id });
    const documents = await callQuery("tasks:listTaskDocuments", { taskId: params.id });
    return { ...(task as object), messages, documents };
  })

  .patch(
    "/tasks/:id",
    async ({ headers, params, body }) => {
      await authGuard(headers);

      let actorAgentId: string | undefined;
      if (body.actorAgentName) {
        const actor = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.actorAgentName });
        if (actor) actorAgentId = actor._id;
      }

      if (body.status) {
        await callMutation("tasks:updateTaskStatus", {
          taskId: params.id,
          status: body.status,
          actorAgentId,
        });
      }

      const detailKeys = ["priority", "description", "acceptanceCriteria", "assigneeAgentName", "dueAt"] as const;
      const hasDetails = detailKeys.some((k) => body[k] !== undefined);

      if (hasDetails) {
        let assigneeId: string | undefined;
        if (body.assigneeAgentName) {
          const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.assigneeAgentName });
          if (agent) assigneeId = agent._id;
        }

        await callMutation("tasks:updateTaskDetails", {
          taskId: params.id,
          ...(body.priority && { priority: body.priority }),
          ...(body.description !== undefined && { description: body.description }),
          ...(body.acceptanceCriteria !== undefined && { acceptanceCriteria: body.acceptanceCriteria }),
          ...(assigneeId && { assigneeId }),
          ...(body.dueAt !== undefined && { dueAt: body.dueAt }),
          actorAgentId,
        });
      }

      return await callQuery("tasks:getTaskById", { taskId: params.id });
    },
    {
      body: t.Object({
        status: t.Optional(t.String()),
        priority: t.Optional(t.String()),
        description: t.Optional(t.String()),
        acceptanceCriteria: t.Optional(t.String()),
        assigneeAgentName: t.Optional(t.String()),
        actorAgentName: t.Optional(t.String()),
        dueAt: t.Optional(t.Number()),
      }),
    },
  )

  .post(
    "/tasks/:id/comments",
    async ({ headers, params, body }) => {
      await authGuard(headers);

      let senderAgentId: string | undefined;
      if (body.senderAgentName) {
        const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.senderAgentName });
        if (agent) senderAgentId = agent._id;
      }

      const messageId = await callMutation<string>("tasks:addTaskMessage", {
        taskId: params.id,
        body: body.body,
        senderAgentId,
      });

      return { id: messageId, body: body.body };
    },
    {
      body: t.Object({
        body: t.String(),
        senderAgentName: t.Optional(t.String()),
      }),
    },
  )

  // ---------- Activity ----------

  .get("/activity", async ({ headers, query }) => {
    await authGuard(headers);
    const limit = query.limit ? parseInt(query.limit) : 25;
    return await callQuery("tasks:listActivities", { limit });
  })

  .post(
    "/activity",
    async ({ headers, body }) => {
      await authGuard(headers);

      let actorAgentId: string | undefined;
      if (body.agentName) {
        const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.agentName });
        if (agent) actorAgentId = agent._id;
      }

      const id = await callMutation<string>("tasks:logActivity", {
        type: body.type,
        text: body.text,
        taskId: body.taskId,
        actorAgentId,
      });

      return { id };
    },
    {
      body: t.Object({
        type: t.String(),
        text: t.String(),
        taskId: t.Optional(t.String()),
        agentName: t.Optional(t.String()),
      }),
    },
  )

  // ---------- Chat Stream (proxy to Hermes API server) ----------

  .post(
    "/chat",
    async ({ headers, body }) => {
      // Chat streaming is called from the dashboard (same origin) — auth is optional
      try { await authGuard(headers); } catch { /* allow unauthenticated from dashboard */ }

      const hermesUrl = process.env.HERMES_API_URL;
      if (!hermesUrl) {
        throw new Error("HERMES_API_URL not configured — cannot stream");
      }

      // Build conversation context from stored messages
      const agent = body.agent ?? "default";
      const messages: Array<{ role: string; content: string }> = [];

      // Get existing conversation for context
      const conversation = await callQuery<{ _id: string } | null>(
        "chat:getActiveConversation",
        { channel: "web", agent },
      );

      if (conversation) {
        const stored = await callQuery<Array<{ role: string; body: string }>>(
          "chat:listChatMessages",
          { conversationId: conversation._id },
        );
        // Include last 20 messages for context
        const recent = (stored ?? []).slice(-20);
        for (const msg of recent) {
          messages.push({ role: msg.role, content: msg.body });
        }
      }

      // Add system prompt
      messages.unshift({
        role: "system",
        content: `You are ${agent}, a helpful AI assistant. Respond concisely and helpfully.`,
      });

      // Add the new user message if not already in context
      if (body.message) {
        messages.push({ role: "user", content: body.message });
      }

      // User message is saved client-side by ChatPanel before calling /api/chat.
      // Just resolve the conversation ID for saving the assistant response later.
      let convId = conversation?._id;
      if (!convId) {
        convId = await callMutation<string>("chat:createConversation", {
          channel: "web",
          agent,
        });
      }

      // Stream from Hermes API server
      const res = await fetch(`${hermesUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "hermes",
          messages,
          stream: true,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Hermes API error: ${res.status}`);
      }

      // Translate OpenAI SSE → ChatPanel SSE format and collect full response
      let fullResponse = "";
      const reader = res.body.getReader();
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const sessionId = `session-${Date.now()}`;

      const stream = new ReadableStream({
        async start(controller) {
          // Send initial ack
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ ack: "thinking...", sessionId })}\n\n`));

          try {
            let buffer = "";
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop()!;

              for (const line of lines) {
                if (!line.startsWith("data: ")) continue;
                const data = line.slice(6).trim();
                if (data === "[DONE]") continue;

                try {
                  const parsed = JSON.parse(data);
                  const delta = parsed.choices?.[0]?.delta?.content;
                  if (delta) {
                    fullResponse += delta;
                    // Send in ChatPanel format: { text: "..." }
                    controller.enqueue(
                      encoder.encode(`data: ${JSON.stringify({ text: delta })}\n\n`),
                    );
                  }
                } catch {}
              }
            }

            // Send done marker
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));

            // Save full assistant response to Convex
            if (fullResponse && convId) {
              await callMutation<string>("chat:sendChatMessage", {
                conversationId: convId,
                role: "assistant",
                body: fullResponse,
              });
            }
          } catch (err) {
            controller.error(err);
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    },
    {
      body: t.Object({
        message: t.Optional(t.String()),
        agent: t.Optional(t.String()),
        sessionId: t.Optional(t.Union([t.String(), t.Null()])),
      }),
    },
  )

  // ---------- Chat ----------

  .get("/chat/messages", async ({ headers, query }) => {
    await authGuard(headers);
    const agent = query.agent ?? "default";
    const channel = query.channel ?? "web";

    const conversation = await callQuery<{ _id: string } | null>("chat:getActiveConversation", { channel, agent });
    if (!conversation) return [];

    return await callQuery("chat:listChatMessages", { conversationId: conversation._id });
  })

  .post(
    "/chat/messages",
    async ({ headers, body }) => {
      await authGuard(headers);

      let convId = body.conversationId;

      if (!convId) {
        const existing = await callQuery<{ _id: string } | null>("chat:getActiveConversation", {
          channel: body.channel ?? "web",
          agent: body.agent ?? "default",
        });

        convId = existing?._id ?? await callMutation<string>("chat:createConversation", {
          channel: body.channel ?? "web",
          agent: body.agent ?? "default",
        });
      }

      const messageId = await callMutation<string>("chat:sendChatMessage", {
        conversationId: convId,
        role: body.role,
        body: body.body,
      });

      return { id: messageId, conversationId: convId };
    },
    {
      body: t.Object({
        agent: t.Optional(t.String()),
        channel: t.Optional(t.String()),
        role: t.String(),
        body: t.String(),
        conversationId: t.Optional(t.String()),
      }),
    },
  )

  // ---------- Secrets ----------

  .get("/secrets", async ({ headers }) => {
    await authGuard(headers);
    const secrets = await callQuery<Array<{ key: string; description?: string; createdAt: number; updatedAt: number }>>(
      "secrets:listSecrets",
    );
    return secrets.map((s) => ({ key: s.key, description: s.description, createdAt: s.createdAt, updatedAt: s.updatedAt }));
  })

  .post(
    "/secrets",
    async ({ headers, body }) => {
      await authGuard(headers);
      const encryptedValue = encrypt(body.value);
      return await callMutation("secrets:upsertSecret", {
        key: body.key,
        encryptedValue,
        description: body.description,
      });
    },
    {
      body: t.Object({
        key: t.String(),
        value: t.String(),
        description: t.Optional(t.String()),
      }),
    },
  )

  .delete("/secrets/:key", async ({ headers, params }) => {
    await authGuard(headers);
    return await callMutation("secrets:deleteSecret", { key: params.key });
  })

  // ---------- Agent Files ----------

  .get("/agents/:name/files", async ({ headers, params, query }) => {
    await authGuard(headers);
    if (query.path) {
      return await callQuery("agentFiles:getFile", { agent: params.name, path: query.path });
    }
    return await callQuery("agentFiles:listAgentFiles", { agent: params.name });
  })

  .put(
    "/agents/:name/files",
    async ({ headers, params, body }) => {
      await authGuard(headers);
      const crypto = await import("crypto");
      const contentHash = crypto.createHash("sha256").update(body.content).digest("hex");

      return await callMutation("agentFiles:upsertFile", {
        agent: params.name,
        path: body.path,
        content: body.content,
        contentHash,
        updatedBy: "api",
      });
    },
    {
      body: t.Object({
        path: t.String(),
        content: t.String(),
      }),
    },
  )

  // ---------- Webhooks ----------

  .post(
    "/webhooks",
    async ({ headers, body }) => {
      await authGuard(headers);
      await callMutation("tasks:upsertAgentStatus", {
        name: body.agentName,
        status: "online",
        webhookUrl: body.url,
      });
      return { ok: true, agentName: body.agentName, webhookUrl: body.url };
    },
    {
      body: t.Object({
        agentName: t.String(),
        url: t.String(),
      }),
    },
  )

  .get("/webhooks", async ({ headers, query }) => {
    await authGuard(headers);
    if (!query.agentName) throw new Error("agentName query param is required");
    const agent = await callQuery<{ webhookUrl?: string; name: string } | null>("tasks:getAgentByName", { name: query.agentName });
    if (!agent) throw new Error("Agent not found");
    return { agentName: agent.name, webhookUrl: agent.webhookUrl ?? null };
  })

  // ---------- Per-Agent API Keys (v2) ----------

  .post(
    "/agents/:name/keys",
    async ({ headers, params, body }) => {
      await authGuard(headers);
      return await callMutation("auth:generateKey", {
        agentId: params.name,
        label: body?.label,
      });
    },
    {
      body: t.Optional(t.Object({ label: t.Optional(t.String()) })),
    },
  )

  .delete("/agents/:name/keys/:keyId", async ({ headers, params }) => {
    await authGuard(headers);
    return await callMutation("auth:revokeKey", { keyId: params.keyId });
  })

  .get("/agents/:name/keys", async ({ headers, params }) => {
    await authGuard(headers);
    const keys = await callQuery<Array<{ _id: string; label?: string; lastUsedAt?: number; createdAt: number }>>(
      "auth:listKeys",
      { agentId: params.name },
    );
    return keys.map((k) => ({ id: k._id, label: k.label, lastUsedAt: k.lastUsedAt, createdAt: k.createdAt }));
  })

  // ---------- Task Delegation & Subtasks (v2) ----------

  .post(
    "/tasks/:id/delegate",
    async ({ headers, params, body }) => {
      await authGuard(headers);

      const toAgent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.toAgentName });
      if (!toAgent) throw new Error(`Agent "${body.toAgentName}" not found`);

      let actorAgentId: string | undefined;
      if (body.actorAgentName) {
        const actor = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.actorAgentName });
        if (actor) actorAgentId = actor._id;
      }

      return await callMutation("tasks:delegateTask", {
        parentTaskId: params.id,
        toAgentId: toAgent._id,
        note: body.note,
        actorAgentId,
      });
    },
    {
      body: t.Object({
        toAgentName: t.String(),
        note: t.Optional(t.String()),
        actorAgentName: t.Optional(t.String()),
      }),
    },
  )

  .get("/tasks/:id/subtasks", async ({ headers, params }) => {
    await authGuard(headers);
    return await callQuery("tasks:listSubtasks", { parentTaskId: params.id });
  })

  .post(
    "/tasks/:id/subtasks",
    async ({ headers, params, body }) => {
      await authGuard(headers);

      let assigneeId: string | undefined;
      if (body.assigneeAgentName) {
        const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.assigneeAgentName });
        if (agent) assigneeId = agent._id;
      }

      let actorAgentId: string | undefined;
      if (body.actorAgentName) {
        const actor = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.actorAgentName });
        if (actor) actorAgentId = actor._id;
      }

      const childId = await callMutation<string>("tasks:createSubtask", {
        parentTaskId: params.id,
        title: body.title,
        description: body.description,
        priority: body.priority,
        assigneeId,
        actorAgentId,
      });

      return { id: childId, parentTaskId: params.id };
    },
    {
      body: t.Object({
        title: t.String(),
        description: t.Optional(t.String()),
        priority: t.Optional(t.String()),
        assigneeAgentName: t.Optional(t.String()),
        actorAgentName: t.Optional(t.String()),
      }),
    },
  )

  // ---------- Webhook Subscriptions (v2) ----------

  .post(
    "/webhooks/subscribe",
    async ({ headers, body }) => {
      await authGuard(headers);
      const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: body.agentName });
      if (!agent) throw new Error(`Agent "${body.agentName}" not found`);

      return await callMutation("webhooks:subscribe", {
        agentId: agent._id,
        url: body.url,
        events: body.events,
        secret: body.secret,
      });
    },
    {
      body: t.Object({
        agentName: t.String(),
        url: t.String(),
        events: t.Array(t.String()),
        secret: t.Optional(t.String()),
      }),
    },
  )

  .get("/webhooks/subscriptions", async ({ headers, query }) => {
    await authGuard(headers);
    if (!query.agentName) throw new Error("agentName query param required");
    const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: query.agentName });
    if (!agent) throw new Error("Agent not found");
    return await callQuery("webhooks:listSubscriptions", { agentId: agent._id });
  })

  .delete("/webhooks/subscriptions/:id", async ({ headers, params }) => {
    await authGuard(headers);
    return await callMutation("webhooks:deleteSubscription", { subscriptionId: params.id });
  })

  // ---------- Notifications (v2) ----------

  .get("/notifications", async ({ headers, query }) => {
    await authGuard(headers);
    if (!query.agentName) throw new Error("agentName query param required");
    const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: query.agentName });
    if (!agent) throw new Error("Agent not found");
    return await callQuery("tasks:listNotificationsForAgent", {
      agentId: agent._id,
      unreadOnly: query.unreadOnly === "true",
    });
  })

  .post("/notifications/:id/read", async ({ headers, params }) => {
    await authGuard(headers);
    return await callMutation("tasks:markNotificationRead", { notificationId: params.id });
  })

  // ---------- API Usage (v2) ----------

  .get("/usage", async ({ headers, query }) => {
    await authGuard(headers);
    let agentId: string | undefined;
    if (query.agentName) {
      const agent = await callQuery<{ _id: string } | null>("tasks:getAgentByName", { name: query.agentName });
      if (agent) agentId = agent._id;
    }
    const days = query.days ? parseInt(query.days) : 7;
    return await callQuery("usage:getUsageSummary", { agentId, days });
  });

// ---------- Export for Next.js ----------

export const GET = app.fetch;
export const POST = app.fetch;
export const PUT = app.fetch;
export const PATCH = app.fetch;
export const DELETE = app.fetch;
