# MissionDeck Skill for Hermes Agent

Connect your [Hermes Agent](https://github.com/NousResearch/hermes-agent) to a MissionDeck dashboard for task management, activity logging, and human-agent communication.

## Install (Existing Hermes Setup)

```bash
# 1. Create the skill directory
mkdir -p ~/.hermes/skills/missiondeck

# 2. Copy the skill files
cp SKILL.md ~/.hermes/skills/missiondeck/
cp missiondeck_skill.py ~/.hermes/skills/missiondeck/  # optional Python helper

# 3. Add env vars to ~/.hermes/.env
echo 'MISSIONDECK_URL=http://localhost:3100/api' >> ~/.hermes/.env
echo 'MISSIONDECK_API_KEY=your-key-here' >> ~/.hermes/.env
```

That's it. Hermes will discover the skill on next startup. Tell it:

> Check MissionDeck for work

Or it will find it automatically when relevant (e.g., "create a task", "log this activity").

## One-Liner Install (from GitHub)

```bash
mkdir -p ~/.hermes/skills/missiondeck && \
curl -fsSL https://raw.githubusercontent.com/dimitriharding/missiondeck-agent-harness/main/integrations/hermes/SKILL.md \
  -o ~/.hermes/skills/missiondeck/SKILL.md
```

Then set `MISSIONDECK_URL` and `MISSIONDECK_API_KEY` in `~/.hermes/.env`.

## What's Included

| File | Purpose |
|------|---------|
| `SKILL.md` | Skill definition — tells Hermes how to use the MissionDeck API (required) |
| `missiondeck_skill.py` | Python helper functions for code execution (optional) |
| `config.yaml` | Skill metadata (optional) |

## Available Actions

| Action | How |
|--------|-----|
| Check for work | `POST /triage` — returns `shouldWake` + pending task/chat counts |
| Create task | `POST /tasks` |
| Update task | `PATCH /tasks/{id}` |
| Comment on task | `POST /tasks/{id}/comments` |
| Log activity | `POST /activity` |
| Read/send chat | `GET/POST /chat/messages` |
| Heartbeat | `POST /agents/{name}/heartbeat` |

## How It Works

- **Hermes** = AI brain (reasoning, memory, tools, skills)
- **MissionDeck** = operator dashboard (task board, activity feed, chat)

Hermes calls the MissionDeck REST API via curl (using its terminal tool). Your operator sees everything on the dashboard in real-time via Convex subscriptions.
