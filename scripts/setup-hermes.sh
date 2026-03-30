#!/bin/bash
set -e

echo ""
echo "==========================================="
echo "  MissionDeck + Hermes Agent Setup"
echo "==========================================="
echo ""

# ---------- Helpers ----------

# Read a value from .env or .env.local (prefers .env, falls back to .env.local)
env_file_val() {
  local key="$1"
  local val
  val=$(grep "^${key}=" .env 2>/dev/null | cut -d= -f2- | tr -d '"')
  [ -z "$val" ] && val=$(grep "^${key}=" .env.local 2>/dev/null | cut -d= -f2- | tr -d '"')
  echo "$val"
}

# Check if a key has a non-empty value in environment, .env, or .env.local
has_env() {
  local key="$1"
  local val="${!key}"
  [ -z "$val" ] && val=$(env_file_val "$key")
  [ -n "$val" ]
}

# Write a key to .env — if not already there, copy from .env.local first
ensure_env() {
  local key="$1"
  if grep -q "^${key}=" .env 2>/dev/null; then
    return 0  # already in .env
  fi
  local val
  val=$(grep "^${key}=" .env.local 2>/dev/null | cut -d= -f2- | tr -d '"')
  if [ -n "$val" ]; then
    echo "${key}=${val}" >> .env
    return 0
  fi
  return 1  # not found anywhere
}

# ---------- Sync keys from .env.local → .env ----------
# If .env.local has keys that .env doesn't, copy them over so Docker
# and local dev use the same credentials.

if [ -f .env.local ]; then
  for key in MISSIONDECK_API_KEY SECRETS_MASTER_KEY ANTHROPIC_API_KEY CLAUDE_SETUP_TOKEN \
             OPENAI_API_KEY OPENROUTER_API_KEY TELEGRAM_BOT_TOKEN TELEGRAM_ALLOWED_USERS; do
    ensure_env "$key" 2>/dev/null || true
  done
fi

# ---------- [1/6] LLM Provider ----------

if has_env "ANTHROPIC_API_KEY" || has_env "CLAUDE_SETUP_TOKEN" || \
   has_env "OPENAI_API_KEY" || has_env "OPENROUTER_API_KEY"; then
  echo "[1/6] LLM provider — already configured, skipping."
  echo ""
else
  echo "[1/6] Choose your LLM provider"
  echo ""
  echo "  1. Claude (Anthropic) — recommended"
  echo "  2. OpenAI (GPT-4o / Codex)"
  echo "  3. OpenRouter (200+ models)"
  echo "  4. All of the above"
  echo "  5. Skip (configure later)"
  echo ""
  read -p "  > " LLM_CHOICE

  case "$LLM_CHOICE" in
    1) node scripts/oauth-provider.mjs claude ;;
    2) node scripts/oauth-provider.mjs openai ;;
    3) node scripts/oauth-provider.mjs openrouter ;;
    4)
      node scripts/oauth-provider.mjs claude
      node scripts/oauth-provider.mjs openai
      node scripts/oauth-provider.mjs openrouter
      ;;
    5)
      echo "  Skipped. Set API keys in .env later."
      echo ""
      ;;
    *)
      echo "  Invalid choice, skipping."
      echo ""
      ;;
  esac
fi

# ---------- [2/6] Telegram ----------

if has_env "TELEGRAM_BOT_TOKEN"; then
  echo "[2/6] Telegram — already configured, skipping."
  echo ""
else
  echo "[2/6] Telegram Bot Setup"
  echo ""
  read -p "  Connect a Telegram bot? (y/n) > " TELEGRAM_CHOICE

  if [ "$TELEGRAM_CHOICE" = "y" ] || [ "$TELEGRAM_CHOICE" = "Y" ]; then
    echo ""
    echo "  Setup steps:"
    echo "  1. Open Telegram and message @BotFather"
    echo "  2. Send /newbot and follow the prompts"
    echo "  3. Copy the bot token (format: 123456789:ABCdef...)"
    echo ""
    read -p "  Bot token: " TELEGRAM_BOT_TOKEN

    echo ""
    echo "  Now get your Telegram user ID:"
    echo "  1. Message @userinfobot in Telegram"
    echo "  2. Copy the numeric ID it returns"
    echo ""
    read -p "  User ID: " TELEGRAM_USER_ID

    if [ -f .env ]; then
      sed -i.bak '/^TELEGRAM_BOT_TOKEN=/d' .env 2>/dev/null || true
      sed -i.bak '/^TELEGRAM_ALLOWED_USERS=/d' .env 2>/dev/null || true
      rm -f .env.bak
    fi
    echo "TELEGRAM_BOT_TOKEN=$TELEGRAM_BOT_TOKEN" >> .env
    echo "TELEGRAM_ALLOWED_USERS=$TELEGRAM_USER_ID" >> .env

    echo "  ✓ Telegram configured"
    echo ""
  else
    echo "  Skipped."
    echo ""
  fi
fi

# ---------- [3/6] Agent Identity ----------

# Check if SOUL.md still has unresolved template placeholders
if [ -f hermes/SOUL.md ] && ! grep -q "{{AGENT_NAME}}" hermes/SOUL.md; then
  # Already customized — extract name from the first heading
  AGENT_NAME=$(grep "^# " hermes/SOUL.md | head -1 | sed 's/^# //')
  AGENT_NAME=${AGENT_NAME:-Hermes}
  echo "[3/6] Agent identity — already configured as \"$AGENT_NAME\", skipping."
  echo ""
else
  echo "[3/6] Agent Identity"
  echo ""
  read -p "  Agent name (default: Hermes): " AGENT_NAME
  AGENT_NAME=${AGENT_NAME:-Hermes}

  read -p "  Role (default: Personal Assistant): " AGENT_ROLE
  AGENT_ROLE=${AGENT_ROLE:-Personal Assistant}

  sed "s/{{AGENT_NAME}}/$AGENT_NAME/g; s/{{AGENT_ROLE}}/$AGENT_ROLE/g" hermes/SOUL.md > hermes/SOUL.md.tmp
  mv hermes/SOUL.md.tmp hermes/SOUL.md

  echo "  ✓ Generated hermes/SOUL.md for $AGENT_NAME ($AGENT_ROLE)"
  echo ""
fi

# ---------- [4/6] MissionDeck Keys ----------

echo "[4/6] Generating MissionDeck keys..."

if grep -q "^MISSIONDECK_API_KEY=" .env 2>/dev/null; then
  API_KEY=$(grep "^MISSIONDECK_API_KEY=" .env | cut -d= -f2-)
  echo "  ✓ MISSIONDECK_API_KEY already exists"
else
  API_KEY=$(openssl rand -hex 16)
  echo "MISSIONDECK_API_KEY=$API_KEY" >> .env
  echo "  ✓ MISSIONDECK_API_KEY generated"
fi

if grep -q "^SECRETS_MASTER_KEY=" .env 2>/dev/null; then
  echo "  ✓ SECRETS_MASTER_KEY already exists"
else
  MASTER_KEY=$(openssl rand -hex 32)
  echo "SECRETS_MASTER_KEY=$MASTER_KEY" >> .env
  echo "  ✓ SECRETS_MASTER_KEY generated"
fi
echo ""

# ---------- [5/6] Start Docker ----------

echo "[5/6] Starting Docker services..."
echo ""

# Resolve docker compose command
if command -v docker &>/dev/null; then
  DOCKER_COMPOSE="docker compose"
elif command -v docker-compose &>/dev/null; then
  DOCKER_COMPOSE="docker-compose"
else
  for candidate in \
      "/Applications/Docker.app/Contents/Resources/bin/docker" \
      "$HOME/.docker/bin/docker" \
      "/usr/local/bin/docker"; do
    if [ -x "$candidate" ]; then
      DOCKER_COMPOSE="$candidate compose"
      break
    fi
  done
fi

if [ -z "$DOCKER_COMPOSE" ]; then
  echo "  ✗ Docker not found."
  echo ""
  echo "  Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
  echo "  Then re-run: npm run setup:hermes"
  echo ""
  echo "  Or start manually once Docker is installed:"
  echo "    docker compose up -d"
  exit 1
fi

$DOCKER_COMPOSE up -d
echo ""

# Wait for MissionDeck to be healthy
echo "  Waiting for MissionDeck to start..."
for i in $(seq 1 30); do
  if curl -s http://localhost:3100/api/health > /dev/null 2>&1; then
    echo "  ✓ MissionDeck is running"
    break
  fi
  sleep 2
done

# Register agent
echo "  Registering $AGENT_NAME with MissionDeck..."
curl -s -X POST http://localhost:3100/api/agents/register \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $API_KEY" \
  -d "{\"name\": \"$AGENT_NAME\", \"role\": \"${AGENT_ROLE:-Personal Assistant}\"}" > /dev/null 2>&1

echo "  ✓ Agent \"$AGENT_NAME\" registered"
echo ""

# ---------- [6/6] Done ----------

echo "==========================================="
echo "  Setup Complete!"
echo "==========================================="
echo ""
echo "  Dashboard:   http://localhost:3100"
echo "  Convex UI:   http://localhost:6791"
echo "  API:         http://localhost:3100/api"
echo "  API Key:     $API_KEY"

if has_env "TELEGRAM_BOT_TOKEN"; then
  echo "  Telegram:    Message your bot to start chatting"
fi

echo ""
echo "  $AGENT_NAME will:"
echo "  • Check /api/triage on heartbeat (cheap model first)"
echo "  • Report tasks + activity to the dashboard"
echo "  • Respond to Telegram messages"
echo ""
echo "  Useful commands:"
echo "    $DOCKER_COMPOSE logs -f hermes    # Hermes logs"
echo "    $DOCKER_COMPOSE logs -f app       # MissionDeck logs"
echo "    $DOCKER_COMPOSE ps                # Service status"
echo "    $DOCKER_COMPOSE down              # Stop all"
echo ""
