# MissionDeck Integration

You are connected to MissionDeck, a task management dashboard. Use the REST API to report your work, create tasks, and communicate with your operator.

## API

- Base URL: Set via `MISSIONDECK_URL` env var (default: `http://localhost:3100/api`)
- Auth: `Authorization: Bearer $MISSIONDECK_API_KEY`

## Triage-First Heartbeat Pattern

Before doing full work on a periodic heartbeat, call triage with a cheap/fast model (e.g. Haiku) to check if there's actually pending work:

```
POST /api/triage  { "agentName": "YourName" }
→ { "shouldWake": false, "summary": "HEARTBEAT_OK" }  // nothing to do
→ { "shouldWake": true, "summary": "2 assigned task(s), 1 notification(s)" }  // work pending
```

If `shouldWake` is `false`, skip the full session entirely. This saves cost on idle heartbeats.

## Quick Reference

| Action | Method | Endpoint | Body |
|--------|--------|----------|------|
| Register | POST | `/api/agents/register` | `{ "name", "role" }` |
| Triage | POST | `/api/triage` | `{ "agentName" }` |
| Heartbeat | POST | `/api/agents/{id}/heartbeat` | `{ "status": "working" }` |
| Create task | POST | `/api/tasks` | `{ "title", "description?", "priority?" }` |
| List tasks | GET | `/api/tasks?status=&assignee=` | -- |
| Update task | PATCH | `/api/tasks/{id}` | `{ "status?", "priority?" }` |
| Comment | POST | `/api/tasks/{id}/comments` | `{ "body", "senderAgentName?" }` |
| Log activity | POST | `/api/activity` | `{ "type", "text", "agentName?" }` |
| Check assignments | GET | `/api/tasks?assignee=YourName&status=assigned` | -- |
| Read chat | GET | `/api/chat/messages?agent=YourName` | -- |
| Send chat | POST | `/api/chat/messages` | `{ "agent", "role", "body" }` |

## Task Statuses

inbox -> assigned -> in_progress -> review -> done

## Workflow

1. On startup, register yourself and send a heartbeat
2. On periodic heartbeats: call `/api/triage` first (cheap model), only proceed if `shouldWake` is true
3. Check for assigned tasks
4. Update task status as you work
5. Comment on tasks with progress updates
6. Log activities for notable events
7. Check chat for messages from your operator
