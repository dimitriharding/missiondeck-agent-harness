import { v } from "convex/values";

export const taskStatus = v.union(
  v.literal("inbox"),
  v.literal("assigned"),
  v.literal("in_progress"),
  v.literal("review"),
  v.literal("done"),
  v.literal("archived"),
);

export const agentStatus = v.union(
  v.literal("online"),
  v.literal("busy"),
  v.literal("offline"),
  v.literal("coding"),
  v.literal("planning"),
  v.literal("reviewing"),
  v.literal("documenting"),
  v.literal("working"),
);

export const taskPriority = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);
