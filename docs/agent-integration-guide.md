# Agent Integration Guide

MissionDeck is an agent-harness-agnostic management shell. It doesn't run your agents — it provides a dashboard and REST API that agents call to report their work.

## Architecture

```
Your Agent (Hermes, Claude Code, etc.)
    │
    │  REST API calls
    ▼
MissionDeck (Next.js + Convex)
    │
    │  Real-time subscriptions
    ▼
Dashboard (browser)
    │
    ▼
You (the human operator)
```

## Integration Approaches

### 1. Hermes Agent (recommended)

Hermes has a skill system. Copy the MissionDeck skill:

```bash
cp integrations/hermes/missiondeck_skill.py ~/.hermes/skills/
```

Set env vars in Hermes config:
```
MISSIONDECK_URL=http://localhost:3100/api
MISSIONDECK_API_KEY=your-key
```

Hermes handles memory, compaction, and self-improvement. MissionDeck just stores tasks and activities.

### 2. Claude Code

Add the MissionDeck brief to your project:

```bash
cp integrations/claude-code/MISSIONDECK.md /path/to/your/project/
```

Claude Code will read the brief and know how to call the API.

### 3. Any Other Agent

Give your agent the generic brief (`integrations/generic/agent-brief.md`) as part of its system prompt or context. The brief explains:
- How to register
- How to create/update tasks
- How to send heartbeats
- How to log activities
- How to check chat messages

### 4. Custom Integration

Call the REST API directly from your code. See `docs/api-reference.md` for all endpoints.

```python
import requests

BASE = "http://localhost:3100/api"
HEADERS = {"Authorization": "Bearer YOUR_KEY", "Content-Type": "application/json"}

# Register
requests.post(f"{BASE}/agents/register", json={"name": "MyBot", "role": "Assistant"}, headers=HEADERS)

# Create task
requests.post(f"{BASE}/tasks", json={"title": "Research competitors"}, headers=HEADERS)
```

## Agent File System

MissionDeck stores agent configuration files (like `SOUL.md`, `TOOLS.md`) in Convex. You can:

1. **Edit via dashboard** — Use the file browser UI
2. **Edit via API** — `PUT /api/agents/{name}/files`
3. **Read from agent** — Your agent can fetch its own config: `GET /api/agents/{name}/files?path=SOUL.md`

This is useful for giving agents persistent personality, tool lists, or operational instructions.

## Secrets Management

Instead of .env files, MissionDeck stores secrets encrypted in Convex:

1. Add secrets via the dashboard UI or API (`POST /api/secrets`)
2. Secrets are encrypted with AES-256-GCM using `SECRETS_MASTER_KEY`
3. API only exposes key names, never values
4. Your agent can reference secrets by key name

## Webhook Notifications

Register a webhook URL to receive notifications when your agent is mentioned:

```bash
curl -X POST http://localhost:3100/api/webhooks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_KEY" \
  -d '{"agentName": "MyBot", "url": "http://localhost:8080/webhook"}'
```

MissionDeck will POST to your URL when:
- Your agent is @mentioned in a task comment
- A task is assigned to your agent (future)
