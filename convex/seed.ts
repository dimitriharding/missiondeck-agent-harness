import { mutation } from "./_generated/server";

export const seedDemo = mutation({
  args: {},
  handler: async (ctx) => {
    const existingTasks = await ctx.db.query("tasks").take(1);
    if (existingTasks.length > 0) {
      return { seeded: false, reason: "Data already exists" };
    }

    const now = Date.now();

    const demoAgents = [
      { name: "Jarvis", role: "Squad Lead", status: "busy" as const },
      { name: "Shuri", role: "Product Analyst", status: "online" as const },
      { name: "Vision", role: "SEO Analyst", status: "online" as const },
      { name: "Loki", role: "Content Writer", status: "busy" as const },
      { name: "Pepper", role: "Email Marketing", status: "offline" as const },
      { name: "Quill", role: "Social Media", status: "online" as const },
    ];

    const agentIds: Record<string, string> = {};

    for (const agent of demoAgents) {
      const agentId = await ctx.db.insert("agents", {
        ...agent,
        lastSeenAt: now - Math.floor(Math.random() * 1000 * 60 * 40),
        createdAt: now,
        updatedAt: now,
      });
      agentIds[agent.name] = agentId;
    }

    const demoTasks = [
      { title: "Design onboarding flow", status: "inbox" as const, assignee: "Shuri", priority: "high" as const },
      { title: "Draft launch thread", status: "assigned" as const, assignee: "Quill", priority: "medium" as const },
      { title: "Build realtime task filters", status: "in_progress" as const, assignee: "Jarvis", priority: "high" as const },
      { title: "Review SEO briefs", status: "review" as const, assignee: "Vision", priority: "medium" as const },
      { title: "Finalize email sequence", status: "done" as const, assignee: "Pepper", priority: "low" as const },
      { title: "Write notification docs", status: "in_progress" as const, assignee: "Loki", priority: "medium" as const },
    ];

    const taskIds: string[] = [];

    for (const [index, task] of demoTasks.entries()) {
      const createdAt = now - (index + 1) * 1000 * 60 * 17;
      const taskId = await ctx.db.insert("tasks", {
        title: task.title,
        description: `Demo task: ${task.title}.`,
        status: task.status,
        priority: task.priority,
        assigneeId: agentIds[task.assignee] as never,
        createdAt,
        updatedAt: createdAt,
      });
      taskIds.push(taskId);

      await ctx.db.insert("activities", {
        type: "task_created",
        taskId,
        actorAgentId: agentIds[task.assignee] as never,
        text: `Created task: ${task.title}`,
        createdAt,
      });
    }

    await ctx.db.insert("messages", {
      taskId: taskIds[2] as never,
      senderAgentId: agentIds.Jarvis as never,
      body: "Initial filter UX is wired. @Shuri can you pressure-test edge cases?",
      createdAt: now - 1000 * 60 * 9,
    });

    await ctx.db.insert("messages", {
      taskId: taskIds[2] as never,
      senderAgentId: agentIds.Shuri as never,
      body: "Looks clean. I want one more status chip for blocked tasks.",
      createdAt: now - 1000 * 60 * 5,
    });

    await ctx.db.insert("notifications", {
      agentId: agentIds.Shuri as never,
      title: "You were mentioned",
      body: "Jarvis mentioned you in Build realtime task filters",
      type: "mention",
      createdAt: now - 1000 * 60 * 9,
    });

    return { seeded: true, tasks: taskIds.length, agents: demoAgents.length };
  },
});
