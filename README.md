# MissionDeck Agent Harness

An agent-harness-agnostic management shell for personal AI agents. MissionDeck provides a real-time dashboard with streaming chat, Kanban task board, 3D agent floor, and REST API — your agents bring their own AI, memory, and scheduling.

![MissionDeck Dashboard](docs/dashboard.png)

```
┌──────────────────────────────────────────────┐
│  MissionDeck Dashboard                       │
│  Task Board | Agent Floor | Chat | Analytics │
└──────────────┬───────────────────────────────┘
               │ Real-time (Convex)
        ┌──────▼──────┐
        │ Local Convex │
        └──────▲──────┘
               │ REST API + Streaming
┌──────────────┴───────────────────────────────┐
│  Your Agent (Hermes / Claude Code / etc.)    │
│  POST /api/tasks, /api/chat, etc.            │
└──────────────────────────────────────────────┘
```

## Quick Start

### Option 1: Local Development

```bash
git clone https://github.com/dimitriharding/missiondeck-agent-harness.git
cd missiondeck-agent-harness
npm run setup       # Install deps, init Convex, generate keys
npm run dev         # Dashboard: http://localhost:3100
npm run app         # Same as dev, but opens in a desktop-like window (via broz)
```

### Option 2: Docker with Hermes Agent (recommended)

Full guided setup — LLM auth, Telegram bot, streaming chat, sandboxed Hermes:

```bash
npm run setup:hermes
```

This walks you through:
1. LLM provider auth (Claude setup-token, OpenAI Codex device-code, or OpenRouter)
2. Telegram bot setup (optional)
3. Agent identity (name, role)
4. Starts Docker containers: MissionDeck app + Hermes agent

Hermes connects to your locally running Convex (start with `npx convex dev` first).

**Prerequisites:** Docker Desktop, Node.js 18+. If you already have env vars configured (API keys, Telegram token), the setup will skip those steps automatically.

### Option 3: Background Daemon (survives terminal close)

```bash
npm run setup
npm install -g pm2          # one-time
npm run daemon:start        # runs in background
npm run daemon:logs         # view logs
npm run daemon:stop         # stop
pm2 startup                 # auto-start on reboot
```

### Option 4: Cloud Deployment

```bash
npm run setup:cloud         # Convex Cloud + Vercel/Railway
```

## Connect Your Agent

After setup, give your agent these settings (printed by setup):

```
MISSIONDECK_URL=http://localhost:3100/api
MISSIONDECK_API_KEY=<your-key>
```

### Hermes Agent (Docker — easiest)

Already included in `npm run setup:hermes`. The MissionDeck skill and streaming chat are auto-configured:

- **Web chat** streams through Hermes's OpenAI-compatible API server (port 8642)
- **Telegram** works in parallel via the Hermes gateway
- **MissionDeck skill** is mounted into the container — Hermes knows how to manage tasks, log activity, and respond to chat

### Hermes Agent (existing install)

If you already have [Hermes Agent](https://github.com/NousResearch/hermes-agent) installed:

```bash
# Install the MissionDeck skill
mkdir -p ~/.hermes/skills/missiondeck
cp integrations/hermes/SKILL.md ~/.hermes/skills/missiondeck/

# Add your MissionDeck connection to Hermes
echo 'MISSIONDECK_URL=http://localhost:3100/api' >> ~/.hermes/.env
echo 'MISSIONDECK_API_KEY=your-key-here' >> ~/.hermes/.env
```

Or install directly from GitHub (one-liner):

```bash
mkdir -p ~/.hermes/skills/missiondeck && \
curl -fsSL https://raw.githubusercontent.com/dimitriharding/missiondeck-agent-harness/main/integrations/hermes/SKILL.md \
  -o ~/.hermes/skills/missiondeck/SKILL.md
```

Hermes will discover the skill automatically on next startup.

**Enable streaming chat** (optional): Set `API_SERVER_ENABLED=true` in `~/.hermes/.env` and add `HERMES_API_URL=http://localhost:8642/v1` to your MissionDeck `.env.local`. This lets the web dashboard stream responses from Hermes in real-time.

### Claude Code

```bash
cp integrations/claude-code/MISSIONDECK.md /path/to/your/project/
```

### Any Agent

Include `integrations/generic/agent-brief.md` in your agent's system prompt.

## Architecture

### Streaming Chat

The dashboard chat streams responses in real-time, same experience as Telegram:

```
User types message
  → POST /api/chat (saves to Convex + proxies to Hermes)
  → Hermes processes with LLM (Claude, GPT, etc.)
  → SSE tokens stream back to the browser word-by-word
  → Full response saved to Convex on completion
```

When `HERMES_API_URL` is set, the harness proxies to Hermes's OpenAI-compatible API server (`/v1/chat/completions` with streaming). Without it, messages save to Convex and agents pick them up via triage polling.

### Triage-First Heartbeats

Agents should use a **cheap/fast model** (Haiku, GPT-4o-mini) to call `/api/triage` before spinning up a full session:

```bash
curl -X POST http://localhost:3100/api/triage \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"agentName":"Hermes"}'
# → {"shouldWake":false,"summary":"HEARTBEAT_OK"}       = nothing to do
# → {"shouldWake":true,"summary":"2 assigned task(s)"}  = work pending
```

## API Overview

| Action | Method | Endpoint |
|--------|--------|----------|
| **Stream chat** | POST | `/api/chat` |
| **Triage** | POST | `/api/triage` |
| Register agent | POST | `/api/agents/register` |
| List agents | GET | `/api/agents` |
| Heartbeat | POST | `/api/agents/{name}/heartbeat` |
| Create task | POST | `/api/tasks` |
| List tasks | GET | `/api/tasks` |
| Update task | PATCH | `/api/tasks/{id}` |
| Comment | POST | `/api/tasks/{id}/comments` |
| Log activity | POST | `/api/activity` |
| Chat messages | GET/POST | `/api/chat/messages` |
| Secrets | GET/POST/DELETE | `/api/secrets` |
| Agent files | GET/PUT | `/api/agents/{name}/files` |
| Webhooks | GET/POST | `/api/webhooks` |

Full API docs: [docs/api-reference.md](docs/api-reference.md)

## Features

- **Streaming Chat** — Real-time streaming responses via Hermes API server, same feel as Telegram
- **Task Board** — Kanban board with drag-and-drop, inline editing, subtasks, and comments
- **3D Agent Floor** — Three.js visualization of your agents working at their desks
- **Agent Status** — Live status indicators (online, working, coding, planning, reviewing)
- **Activity Feed** — Timeline of all agent activities with color-coded types
- **Analytics** — 90-day activity heatmap and agent performance charts
- **Review Queue** — Two-panel task review with approve/kick-back actions
- **Secrets Manager** — AES-256 encrypted API key management from the UI
- **Agent Files** — View and edit agent config files (SOUL.md, TOOLS.md)
- **Triage Endpoint** — Cost-efficient heartbeat check before full agent sessions
- **Per-Agent API Keys** — SHA-256 hashed keys with prefix `mdk_`
- **Harness Agnostic** — Works with Hermes, Claude Code, OpenCode, or any HTTP-capable agent

## Tech Stack

- **Frontend:** Next.js 15, React 19, Tailwind CSS 4, Three.js, Recharts, Streamdown
- **Backend:** Convex (local or cloud deployment)
- **API:** [Elysia](https://elysiajs.com) (type-safe, fast) via Next.js catch-all route
- **Agent Gateway:** Hermes Agent (optional, for streaming chat + Telegram)
- **No AI SDK required** — MissionDeck doesn't run agents, it manages them

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_CONVEX_URL` | Yes | Convex backend URL (auto-set by `npx convex dev`) |
| `MISSIONDECK_API_KEY` | Yes | Global API key for agent authentication |
| `SECRETS_MASTER_KEY` | Yes | AES-256 encryption key for secrets manager |
| `HERMES_API_URL` | No | Hermes API server URL for streaming chat (e.g. `http://localhost:8642/v1`) |
| `CLAUDE_SETUP_TOKEN` | No | Claude setup-token for Hermes LLM auth |
| `ANTHROPIC_API_KEY` | No | Direct Anthropic API key |
| `OPENAI_API_KEY` | No | OpenAI API key |
| `OPENROUTER_API_KEY` | No | OpenRouter API key |
| `TELEGRAM_BOT_TOKEN` | No | Telegram bot token for Hermes gateway |
| `TELEGRAM_ALLOWED_USERS` | No | Comma-separated Telegram user IDs |

## Project Structure

```
missiondeck-agent-harness/
├── convex/              # Database schema and functions
├── src/
│   ├── app/             # Next.js pages + API routes
│   │   ├── page.tsx     # Dashboard (imports dashboard.tsx)
│   │   ├── review/      # Task review queue
│   │   ├── track/       # Analytics page
│   │   └── api/         # Elysia REST API + streaming proxy
│   ├── components/      # Dashboard UI
│   │   ├── dashboard.tsx    # Main dashboard (Kanban, activity, agent status)
│   │   ├── ChatPanel.tsx    # Streaming chat with voice + file support
│   │   ├── AgentFloor.tsx   # 3D agent visualization (Three.js)
│   │   └── TrackPage.tsx    # Analytics heatmap + charts
│   └── lib/             # Convex HTTP client, auth, crypto
├── integrations/        # Agent briefs and skills
│   ├── hermes/          # Hermes Agent skill (SKILL.md + Python helper)
│   ├── claude-code/     # Claude Code brief
│   └── generic/         # Universal agent brief
├── hermes/              # Docker config for Hermes container
│   ├── Dockerfile       # Installs Hermes via official script
│   ├── entrypoint.sh    # Bridges env vars + enables API server
│   └── SOUL.md          # Agent identity and MissionDeck instructions
├── scripts/             # Setup and utility scripts
│   ├── setup.sh         # Local setup (deps, Convex, keys)
│   ├── setup-hermes.sh  # Guided Docker setup (OAuth, Telegram, identity)
│   └── oauth-provider.mjs  # OAuth flows for Claude/OpenAI/OpenRouter
├── docker-compose.yml   # App + Hermes containers
└── docs/                # API reference and integration guide
```

## License

MIT
