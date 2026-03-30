import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { agentStatus, taskPriority, taskStatus } from "./validators";

export default defineSchema({
  agents: defineTable({
    name: v.string(),
    role: v.string(),
    status: agentStatus,
    currentTaskId: v.optional(v.id("tasks")),
    avatarStorageId: v.optional(v.id("_storage")),
    webhookUrl: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    maxConcurrentTasks: v.optional(v.number()),
    lastSeenAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_name", ["name"])
    .index("by_status", ["status"]),

  // Per-agent API keys (v2)
  agentApiKeys: defineTable({
    agentId: v.id("agents"),
    keyHash: v.string(),
    label: v.optional(v.string()),
    scopes: v.optional(v.array(v.string())),
    lastUsedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_keyHash", ["keyHash"])
    .index("by_agent", ["agentId"]),

  tasks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    acceptanceCriteria: v.optional(v.string()),
    status: taskStatus,
    priority: taskPriority,
    assigneeId: v.optional(v.id("agents")),
    parentTaskId: v.optional(v.id("tasks")),
    tags: v.optional(v.array(v.string())),
    dueAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_assignee", ["assigneeId"])
    .index("by_status_and_assignee", ["status", "assigneeId"])
    .index("by_createdAt", ["createdAt"])
    .index("by_parent", ["parentTaskId"]),

  // Task parent-child relationships (v2)
  taskLinks: defineTable({
    parentTaskId: v.id("tasks"),
    childTaskId: v.id("tasks"),
    linkType: v.string(),
    createdAt: v.number(),
  })
    .index("by_parent", ["parentTaskId"])
    .index("by_child", ["childTaskId"]),

  messages: defineTable({
    taskId: v.id("tasks"),
    senderAgentId: v.optional(v.id("agents")),
    body: v.string(),
    createdAt: v.number(),
  })
    .index("by_task", ["taskId"])
    .index("by_sender", ["senderAgentId"])
    .index("by_createdAt", ["createdAt"]),

  activities: defineTable({
    type: v.string(),
    taskId: v.optional(v.id("tasks")),
    actorAgentId: v.optional(v.id("agents")),
    text: v.string(),
    metadata: v.optional(
      v.object({
        fromStatus: v.optional(taskStatus),
        toStatus: v.optional(taskStatus),
      }),
    ),
    createdAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_task", ["taskId"])
    .index("by_actor", ["actorAgentId"]),

  documents: defineTable({
    taskId: v.optional(v.id("tasks")),
    title: v.string(),
    storageId: v.optional(v.id("_storage")),
    contentType: v.optional(v.string()),
    sizeBytes: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_task", ["taskId"])
    .index("by_createdAt", ["createdAt"]),

  conversations: defineTable({
    title: v.optional(v.string()),
    channel: v.string(),
    agent: v.optional(v.string()),
    lastMessageAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_channel", ["channel"])
    .index("by_channel_agent", ["channel", "agent"]),

  chatMessages: defineTable({
    conversationId: v.id("conversations"),
    role: v.union(v.literal("user"), v.literal("assistant"), v.literal("system")),
    body: v.string(),
    channel: v.string(),
    createdAt: v.number(),
  }).index("by_conversation", ["conversationId"]),

  notifications: defineTable({
    agentId: v.id("agents"),
    title: v.string(),
    body: v.string(),
    type: v.string(),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_agent", ["agentId"])
    .index("by_agent_and_readAt", ["agentId", "readAt"])
    .index("by_createdAt", ["createdAt"]),

  // Webhook event subscriptions (v2)
  webhookSubscriptions: defineTable({
    agentId: v.id("agents"),
    url: v.string(),
    events: v.array(v.string()),
    secret: v.optional(v.string()),
    enabled: v.boolean(),
    lastDeliveredAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_agent", ["agentId"]),

  agentFiles: defineTable({
    agent: v.string(),
    path: v.string(),
    content: v.string(),
    contentHash: v.string(),
    updatedBy: v.string(),
    updatedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_agent", ["agent"])
    .index("by_agent_path", ["agent", "path"])
    .index("by_updatedAt", ["updatedAt"]),

  secrets: defineTable({
    key: v.string(),
    encryptedValue: v.string(),
    description: v.optional(v.string()),
    updatedAt: v.number(),
    createdAt: v.number(),
  }).index("by_key", ["key"]),

  // Lightweight API usage counts (v2)
  apiUsage: defineTable({
    agentId: v.optional(v.id("agents")),
    endpoint: v.string(),
    method: v.string(),
    day: v.string(),
    count: v.number(),
    createdAt: v.number(),
  })
    .index("by_agent_day", ["agentId", "day"])
    .index("by_day", ["day"]),

  // Agent usage tracking (token costs, from source MissionDeck)
  agentUsage: defineTable({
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
    createdAt: v.number(),
  })
    .index("by_agent", ["agent"])
    .index("by_channel", ["channel"])
    .index("by_createdAt", ["createdAt"]),
});
