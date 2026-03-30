import { mutation, query, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { agentStatus, taskPriority, taskStatus } from "./validators";

function extractMentionedAgentNames(text: string) {
  const matches = text.match(/@([a-zA-Z0-9_-]+)/g) ?? [];
  return Array.from(new Set(matches.map((match) => match.slice(1).toLowerCase())));
}

/**
 * Internal action: fire a webhook to wake an agent by name.
 * Called from addTaskMessage when an @mention is detected.
 */
export const wakeAgent = internalAction({
  args: { agentName: v.string(), taskId: v.id("tasks"), messagePreview: v.string(), webhookUrl: v.string() },
  handler: async (_ctx, args) => {
    try {
      const res = await fetch(args.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "mention",
          agent: args.agentName.toLowerCase(),
          reason: `Mentioned in task: ${args.messagePreview.slice(0, 200)}`,
          taskId: args.taskId,
          timestamp: Date.now(),
        }),
      });
      if (!res.ok) {
        console.error(`Wake webhook failed: ${res.status}`);
      }
    } catch (err) {
      console.error(`Wake webhook error: ${err}`);
    }
  },
});

export const createTask = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    status: v.optional(taskStatus),
    priority: v.optional(taskPriority),
    assigneeId: v.optional(v.id("agents")),
    dueAt: v.optional(v.number()),
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const taskId = await ctx.db.insert("tasks", {
      title: args.title,
      description: args.description,
      status: args.status ?? "inbox",
      priority: args.priority ?? "medium",
      assigneeId: args.assigneeId,
      dueAt: args.dueAt,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("activities", {
      type: "task_created",
      taskId,
      actorAgentId: args.actorAgentId,
      text: `Created task: ${args.title}`,
      createdAt: now,
    });

    if (args.actorAgentId) {
      await ctx.db.patch(args.actorAgentId, { lastSeenAt: now, updatedAt: now });
    }

    return taskId;
  },
});

export const updateTaskDetails = mutation({
  args: {
    taskId: v.id("tasks"),
    assigneeId: v.optional(v.union(v.id("agents"), v.null())),
    priority: v.optional(taskPriority),
    dueAt: v.optional(v.union(v.number(), v.null())),
    acceptanceCriteria: v.optional(v.union(v.string(), v.null())),
    description: v.optional(v.union(v.string(), v.null())),
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");

    const now = Date.now();
    await ctx.db.patch(args.taskId, {
      assigneeId: args.assigneeId === null ? undefined : args.assigneeId ?? task.assigneeId,
      priority: args.priority ?? task.priority,
      dueAt: args.dueAt === null ? undefined : args.dueAt ?? task.dueAt,
      acceptanceCriteria: args.acceptanceCriteria === null ? undefined : args.acceptanceCriteria ?? task.acceptanceCriteria,
      description: args.description === null ? undefined : args.description ?? task.description,
      updatedAt: now,
    });

    if (args.actorAgentId) {
      await ctx.db.patch(args.actorAgentId, { lastSeenAt: now, updatedAt: now });
    }

    await ctx.db.insert("activities", {
      type: "task_details_updated",
      taskId: args.taskId,
      text: `Updated details for "${task.title}"`,
      createdAt: now,
    });

    return args.taskId;
  },
});

export const updateTaskStatus = mutation({
  args: {
    taskId: v.id("tasks"),
    status: taskStatus,
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");

    const now = Date.now();
    await ctx.db.patch(args.taskId, { status: args.status, updatedAt: now });

    await ctx.db.insert("activities", {
      type: "task_status_updated",
      taskId: args.taskId,
      actorAgentId: args.actorAgentId,
      text: `Moved "${task.title}" to ${args.status}`,
      metadata: { fromStatus: task.status, toStatus: args.status },
      createdAt: now,
    });

    if (task.assigneeId) {
      await ctx.db.insert("notifications", {
        agentId: task.assigneeId,
        title: "Task status changed",
        body: `${task.title} moved to ${args.status}`,
        type: "task_status_updated",
        createdAt: now,
      });
    }

    if (args.actorAgentId) {
      await ctx.db.patch(args.actorAgentId, { lastSeenAt: now, updatedAt: now });
    }

    return args.taskId;
  },
});

export const addTaskMessage = mutation({
  args: {
    taskId: v.id("tasks"),
    body: v.string(),
    senderAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new Error("Task not found");

    const now = Date.now();
    const messageId = await ctx.db.insert("messages", {
      taskId: args.taskId,
      senderAgentId: args.senderAgentId,
      body: args.body,
      createdAt: now,
    });

    await ctx.db.patch(args.taskId, { updatedAt: now });

    if (args.senderAgentId) {
      await ctx.db.patch(args.senderAgentId, { lastSeenAt: now, updatedAt: now });
    }

    await ctx.db.insert("activities", {
      type: "task_message_added",
      taskId: args.taskId,
      actorAgentId: args.senderAgentId,
      text: `Comment added on "${task.title}"`,
      createdAt: now,
    });

    if (task.assigneeId && task.assigneeId !== args.senderAgentId) {
      await ctx.db.insert("notifications", {
        agentId: task.assigneeId,
        title: "New comment",
        body: `New comment on ${task.title}`,
        type: "task_message_added",
        createdAt: now,
      });
    }

    // Handle @mentions — wake agents via their webhook URLs
    const mentionedNames = extractMentionedAgentNames(args.body);
    const allAgents = mentionedNames.length > 0 ? await ctx.db.query("agents").collect() : [];

    for (const mentionedName of mentionedNames) {
      const mentionedAgent = allAgents.find((a) => a.name.toLowerCase() === mentionedName);
      if (!mentionedAgent || mentionedAgent._id === args.senderAgentId) continue;

      await ctx.db.insert("notifications", {
        agentId: mentionedAgent._id,
        title: "You were mentioned",
        body: `Mentioned in ${task.title}: ${args.body.slice(0, 120)}`,
        type: "mention",
        createdAt: now,
      });

      if (mentionedAgent.webhookUrl) {
        await ctx.scheduler.runAfter(0, internal.tasks.wakeAgent, {
          agentName: mentionedAgent.name,
          taskId: args.taskId,
          messagePreview: args.body.slice(0, 200),
          webhookUrl: mentionedAgent.webhookUrl,
        });
      }
    }

    return messageId;
  },
});

export const logActivity = mutation({
  args: {
    type: v.string(),
    text: v.string(),
    taskId: v.optional(v.id("tasks")),
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const id = await ctx.db.insert("activities", {
      type: args.type,
      text: args.text,
      taskId: args.taskId,
      actorAgentId: args.actorAgentId,
      createdAt: now,
    });

    if (args.actorAgentId) {
      await ctx.db.patch(args.actorAgentId, { lastSeenAt: now, updatedAt: now });
    }

    return id;
  },
});

// --- Queries ---

export const listTasksByStatus = query({
  args: { status: taskStatus },
  handler: async (ctx, args) => {
    const tasks = await ctx.db
      .query("tasks")
      .withIndex("by_status", (q) => q.eq("status", args.status))
      .order("desc")
      .collect();

    return await Promise.all(
      tasks.map(async (task) => {
        const assignee = task.assigneeId ? await ctx.db.get(task.assigneeId) : null;
        return { ...task, assigneeName: assignee?.name, assigneeStatus: assignee?.status };
      }),
    );
  },
});

export const listAllTasks = query({
  args: {},
  handler: async (ctx) => {
    const tasks = await ctx.db.query("tasks").withIndex("by_createdAt").order("desc").collect();
    return await Promise.all(
      tasks.map(async (task) => {
        const assignee = task.assigneeId ? await ctx.db.get(task.assigneeId) : null;
        return { ...task, assigneeName: assignee?.name, assigneeStatus: assignee?.status };
      }),
    );
  },
});

export const getTaskById = query({
  args: { taskId: v.id("tasks") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.taskId);
  },
});

export const listTaskMessages = query({
  args: { taskId: v.id("tasks"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const messages = await ctx.db
      .query("messages")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    const sorted = messages.sort((a, b) => b.createdAt - a.createdAt).slice(0, args.limit ?? 50);

    return await Promise.all(
      sorted.map(async (msg) => {
        const sender = msg.senderAgentId ? await ctx.db.get(msg.senderAgentId) : null;
        return { ...msg, senderName: sender?.name };
      }),
    );
  },
});

export const listTaskDocuments = query({
  args: { taskId: v.id("tasks"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_task", (q) => q.eq("taskId", args.taskId))
      .collect();

    const sorted = docs.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, args.limit ?? 20);

    return await Promise.all(
      sorted.map(async (doc) => ({
        ...doc,
        url: doc.storageId ? await ctx.storage.getUrl(doc.storageId) : null,
      })),
    );
  },
});

export const listActivities = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 25;
    const rows = await ctx.db
      .query("activities")
      .withIndex("by_createdAt")
      .order("desc")
      .take(limit);

    return await Promise.all(
      rows.map(async (activity) => {
        if (!activity.actorAgentId) return { ...activity, actorAgentName: undefined };
        const agent = await ctx.db.get(activity.actorAgentId);
        return { ...activity, actorAgentName: agent?.name };
      }),
    );
  },
});

export const listRecentNotifications = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("notifications")
      .withIndex("by_createdAt")
      .order("desc")
      .take(args.limit ?? 20);
  },
});

export const markNotificationRead = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const n = await ctx.db.get(args.notificationId);
    if (!n) throw new Error("Notification not found");
    if (!n.readAt) await ctx.db.patch(args.notificationId, { readAt: Date.now() });
    return args.notificationId;
  },
});

// --- Agent Status ---

export const upsertAgentStatus = mutation({
  args: {
    name: v.string(),
    role: v.optional(v.string()),
    status: agentStatus,
    currentTaskId: v.optional(v.id("tasks")),
    webhookUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const name = args.name.trim();
    const normalizedName = name.charAt(0).toUpperCase() + name.slice(1);

    const existing = await ctx.db
      .query("agents")
      .withIndex("by_name", (q) => q.eq("name", normalizedName))
      .first();

    if (existing) {
      const patch: Record<string, unknown> = {
        role: args.role ?? existing.role,
        status: args.status,
        currentTaskId: args.currentTaskId,
        lastSeenAt: now,
        updatedAt: now,
      };
      if (args.webhookUrl !== undefined) patch.webhookUrl = args.webhookUrl;
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }

    return await ctx.db.insert("agents", {
      name: normalizedName,
      role: args.role ?? "agent",
      status: args.status,
      currentTaskId: args.currentTaskId,
      webhookUrl: args.webhookUrl,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const deleteAgent = mutation({
  args: { agentId: v.id("agents") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.agentId);
    return { status: "deleted" };
  },
});

export const listAgentStatuses = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("agents").collect();
  },
});

export const getAgentByName = query({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const normalizedName = args.name.trim().charAt(0).toUpperCase() + args.name.trim().slice(1);
    return await ctx.db
      .query("agents")
      .withIndex("by_name", (q) => q.eq("name", normalizedName))
      .first();
  },
});

// --- Task Delegation & Subtasks (v2) ---

export const delegateTask = mutation({
  args: {
    parentTaskId: v.id("tasks"),
    toAgentId: v.id("agents"),
    note: v.optional(v.string()),
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const parentTask = await ctx.db.get(args.parentTaskId);
    if (!parentTask) throw new Error("Parent task not found");
    const toAgent = await ctx.db.get(args.toAgentId);
    if (!toAgent) throw new Error("Target agent not found");

    const now = Date.now();

    // Create subtask
    const childTaskId = await ctx.db.insert("tasks", {
      title: `[Delegated] ${parentTask.title}`,
      description: args.note ?? parentTask.description,
      status: "assigned",
      priority: parentTask.priority,
      assigneeId: args.toAgentId,
      parentTaskId: args.parentTaskId,
      createdAt: now,
      updatedAt: now,
    });

    // Create link
    await ctx.db.insert("taskLinks", {
      parentTaskId: args.parentTaskId,
      childTaskId,
      linkType: "subtask",
      createdAt: now,
    });

    // Activity
    await ctx.db.insert("activities", {
      type: "task_delegated",
      taskId: args.parentTaskId,
      actorAgentId: args.actorAgentId,
      text: `Delegated "${parentTask.title}" to ${toAgent.name}`,
      createdAt: now,
    });

    // Notification
    await ctx.db.insert("notifications", {
      agentId: args.toAgentId,
      title: "Task delegated to you",
      body: `${parentTask.title}${args.note ? `: ${args.note}` : ""}`,
      type: "task_assigned",
      createdAt: now,
    });

    // Fire webhook if agent has one
    if (toAgent.webhookUrl) {
      await ctx.scheduler.runAfter(0, internal.tasks.wakeAgent, {
        agentName: toAgent.name,
        taskId: childTaskId,
        messagePreview: `Delegated: ${parentTask.title}`,
        webhookUrl: toAgent.webhookUrl,
      });
    }

    return { childTaskId, parentTaskId: args.parentTaskId };
  },
});

export const createSubtask = mutation({
  args: {
    parentTaskId: v.id("tasks"),
    title: v.string(),
    description: v.optional(v.string()),
    priority: v.optional(taskPriority),
    assigneeId: v.optional(v.id("agents")),
    actorAgentId: v.optional(v.id("agents")),
  },
  handler: async (ctx, args) => {
    const parentTask = await ctx.db.get(args.parentTaskId);
    if (!parentTask) throw new Error("Parent task not found");

    const now = Date.now();

    const childTaskId = await ctx.db.insert("tasks", {
      title: args.title,
      description: args.description,
      status: args.assigneeId ? "assigned" : "inbox",
      priority: args.priority ?? parentTask.priority,
      assigneeId: args.assigneeId,
      parentTaskId: args.parentTaskId,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("taskLinks", {
      parentTaskId: args.parentTaskId,
      childTaskId,
      linkType: "subtask",
      createdAt: now,
    });

    await ctx.db.insert("activities", {
      type: "task_created",
      taskId: childTaskId,
      actorAgentId: args.actorAgentId,
      text: `Created subtask "${args.title}" under "${parentTask.title}"`,
      createdAt: now,
    });

    return childTaskId;
  },
});

export const listSubtasks = query({
  args: { parentTaskId: v.id("tasks") },
  handler: async (ctx, args) => {
    const links = await ctx.db
      .query("taskLinks")
      .withIndex("by_parent", (q) => q.eq("parentTaskId", args.parentTaskId))
      .collect();

    return await Promise.all(
      links.map(async (link) => {
        const task = await ctx.db.get(link.childTaskId);
        if (!task) return null;
        const assignee = task.assigneeId ? await ctx.db.get(task.assigneeId) : null;
        return { ...task, assigneeName: assignee?.name, linkType: link.linkType };
      }),
    ).then((results) => results.filter(Boolean));
  },
});

// --- Notifications API (v2) ---

export const listNotificationsForAgent = query({
  args: { agentId: v.id("agents"), unreadOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (args.unreadOnly) {
      return await ctx.db
        .query("notifications")
        .withIndex("by_agent_and_readAt", (q) => q.eq("agentId", args.agentId).eq("readAt", undefined))
        .collect();
    }
    return await ctx.db
      .query("notifications")
      .withIndex("by_agent", (q) => q.eq("agentId", args.agentId))
      .order("desc")
      .take(50);
  },
});
