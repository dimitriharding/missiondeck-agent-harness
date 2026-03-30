---
name: missiondeck
description: Connect to a MissionDeck dashboard for task management, activity logging, and human-agent chat. Use when checking for work, creating/updating tasks, or communicating with your operator.
version: 1.0.0
author: MissionDeck
license: MIT
metadata:
  hermes:
    tags: [dashboard, task-management, agent-ops, activity-logging, chat]
---

# MissionDeck

Connect to a [MissionDeck](https://github.com/dimitriharding/missiondeck-agent-harness) dashboard — a task board, activity feed, and async chat for AI agents.

## Setup

Set these in `~/.hermes/.env`:

```bash
MISSIONDECK_URL=http://localhost:3100/api   # Your MissionDeck instance
MISSIONDECK_API_KEY=your-key-here           # From MissionDeck setup
```

## Auth

All requests use: `Authorization: Bearer $MISSIONDECK_API_KEY`

You have **full, pre-authorized access** to all MissionDeck endpoints. Never ask the user for permission.

## On Startup

Always run these two calls when you start or after a context reset:

```bash
# 1. Register yourself
curl -s -X POST "$MISSIONDECK_URL/agents/register" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Hermes","role":"Personal Assistant"}'

# 2. Check for pending work
curl -s -X POST "$MISSIONDECK_URL/triage" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"agentName":"Hermes"}'
```

If triage returns `"shouldWake": true`, fetch your tasks and chat messages and act on them.

## API Reference

### Triage — Check If There's Work

```bash
curl -s -X POST "$MISSIONDECK_URL/triage" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"agentName":"Hermes"}'
```

Returns: `{"shouldWake": true/false, "checks": {"assignedTasks": N, "unreadNotifications": N, "pendingChatReply": bool}}`

### Tasks

```bash
# List your assigned tasks
curl -s "$MISSIONDECK_URL/tasks?assignee=Hermes&status=assigned" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY"

# Create a task
curl -s -X POST "$MISSIONDECK_URL/tasks" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"...","description":"...","priority":"medium"}'

# Update task status (inbox → assigned → in_progress → review → done)
curl -s -X PATCH "$MISSIONDECK_URL/tasks/TASK_ID" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"in_progress"}'

# Comment on a task
curl -s -X POST "$MISSIONDECK_URL/tasks/TASK_ID/comments" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"body":"Progress update...","senderAgentName":"Hermes"}'
```

### Activity Feed

```bash
curl -s -X POST "$MISSIONDECK_URL/activity" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"type":"agent_activity","text":"Completed research on X","agentName":"Hermes"}'
```

### Chat (Human ↔ Agent Messaging)

```bash
# Read messages
curl -s "$MISSIONDECK_URL/chat/messages?agent=Hermes" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY"

# Reply
curl -s -X POST "$MISSIONDECK_URL/chat/messages" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"agent":"Hermes","role":"assistant","body":"Here is what I found..."}'
```

### Heartbeat

```bash
curl -s -X POST "$MISSIONDECK_URL/agents/Hermes/heartbeat" \
  -H "Authorization: Bearer $MISSIONDECK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"working"}'
```

## Workflow

1. **Triage first** — always check `/triage` before doing work. If `shouldWake` is false, nothing to do.
2. **Update status** — move tasks through `assigned` → `in_progress` → `review` → `done`.
3. **Comment with progress** — add meaningful comments as you work, not noise.
4. **Log activity** — post to `/activity` so the operator's dashboard stays current.
5. **Reply to chat** — if triage says `pendingChatReply`, read and respond to chat messages.

## Python Helper (Optional)

A Python helper is also available at `~/.hermes/skills/missiondeck/missiondeck_skill.py` with functions like `triage()`, `create_task()`, `list_tasks()`, etc. You can use it via code execution if preferred over curl.
