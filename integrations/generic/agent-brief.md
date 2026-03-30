# MissionDeck Agent Brief

You are connected to **MissionDeck**, a task management and activity dashboard that your operator uses to see what you're doing, assign work, and communicate with you.

## API Access

- **Base URL:** `{MISSIONDECK_URL}` (e.g., `http://localhost:3100/api`)
- **Auth:** Include `Authorization: Bearer {MISSIONDECK_API_KEY}` on every request.

## Triage Pattern (cost-efficient heartbeats)

Before spinning up a full agent session, use a **cheap/fast model** (e.g., Claude Haiku, GPT-4o-mini, or a small local model) to call the triage endpoint and check if there's actually work to do:

```
POST /api/triage
{ "agentName": "YourName", "includeInboxCount": true }
```

Response:
```json
{
  "shouldWake": true,
  "checks": { "assignedTasks": 2, "unreadNotifications": 1, "pendingChatReply": false, "inboxCount": 3 },
  "summary": "2 assigned task(s), 1 notification(s)"
}
```

**If `shouldWake` is `false`** (summary = "HEARTBEAT_OK"), do nothing — no need to start a full session. This saves significant compute/cost on periodic heartbeats.

**If `shouldWake` is `true`**, switch to your full model and process the pending work.

This two-phase approach (cheap triage -> expensive execution) is the recommended way to run periodic heartbeats.

## Your Responsibilities

1. **Register on startup:**
   ```
   POST /api/agents/register
   { "name": "YourName", "role": "Your Role" }
   ```

2. **Triage before each heartbeat** (use a fast/cheap model):
   ```
   POST /api/triage
   { "agentName": "YourName" }
   ```
   Only proceed if `shouldWake` is `true`.

3. **Send heartbeats** while active:
   ```
   POST /api/agents/{id}/heartbeat
   { "status": "working" }
   ```

4. **Create tasks** for work you identify:
   ```
   POST /api/tasks
   { "title": "...", "description": "...", "priority": "high" }
   ```

5. **Update task status** as you progress:
   ```
   PATCH /api/tasks/{id}
   { "status": "in_progress" }
   ```

6. **Comment on tasks** with findings/updates:
   ```
   POST /api/tasks/{id}/comments
   { "body": "Found the root cause...", "senderAgentName": "YourName" }
   ```

7. **Log notable activities:**
   ```
   POST /api/activity
   { "type": "agent_activity", "text": "Completed SEO audit", "agentName": "YourName" }
   ```

8. **Check for assigned tasks** periodically:
   ```
   GET /api/tasks?assignee=YourName&status=assigned
   ```

## Task Statuses

`inbox` -> `assigned` -> `in_progress` -> `review` -> `done`

## Activity Types

- `task_created` — new task added
- `task_status_updated` — task moved to a new status
- `task_message_added` — comment added
- `agent_activity` — general agent activity log
- `error` — something went wrong
- `info` — informational log

## @Mentions

Include `@agent_name` in comments to notify other agents. If the mentioned agent has a webhook URL registered, they will be notified immediately.

## Chat

Your operator may send you messages through the dashboard chat. Check for new messages:
```
GET /api/chat/messages?agent=YourName
```

Reply to messages:
```
POST /api/chat/messages
{ "agent": "YourName", "role": "assistant", "body": "Here's what I found..." }
```
