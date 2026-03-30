#!/bin/bash
set -e

HERMES_HOME="/root/.hermes"
ENV_FILE="$HERMES_HOME/.env"

# Initialize ~/.hermes directory structure on first container start
if [ ! -f "$ENV_FILE" ]; then
  echo "[hermes] First start — initializing ~/.hermes..."
  mkdir -p "$HERMES_HOME"/{cron,sessions,logs,pairing,hooks,image_cache,audio_cache,memories,skills,whatsapp/session,auth}
  touch "$ENV_FILE"
fi

# Bridge Docker environment variables → ~/.hermes/.env
# Hermes reads its API keys from this file, not from process env vars.
write_env_var() {
  local key="$1"
  local value="${!key}"
  [ -z "$value" ] && return
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
  else
    echo "${key}=${value}" >> "$ENV_FILE"
  fi
}

write_env_var "ANTHROPIC_API_KEY"
write_env_var "OPENAI_API_KEY"
write_env_var "OPENROUTER_API_KEY"
write_env_var "TELEGRAM_BOT_TOKEN"
write_env_var "TELEGRAM_ALLOWED_USERS"
write_env_var "MISSIONDECK_URL"
write_env_var "MISSIONDECK_API_KEY"

# Hermes uses ANTHROPIC_TOKEN for Claude setup-token auth
# Bridge CLAUDE_SETUP_TOKEN → ANTHROPIC_TOKEN
if [ -n "$CLAUDE_SETUP_TOKEN" ]; then
  key="ANTHROPIC_TOKEN"
  value="$CLAUDE_SETUP_TOKEN"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
  else
    echo "${key}=${value}" >> "$ENV_FILE"
  fi
fi

# Enable webhook platform for MissionDeck chat push
# Append webhook config to Hermes config if not already present
CONFIG_FILE="$HERMES_HOME/config.yaml"
if [ -f "$CONFIG_FILE" ] && ! grep -q "webhook:" "$CONFIG_FILE" 2>/dev/null; then
  echo "" >> "$CONFIG_FILE"
  cat /missiondeck-webhook-config.yaml >> "$CONFIG_FILE"
  echo "[hermes] Webhook platform enabled (port 8644)"
elif [ ! -f "$CONFIG_FILE" ]; then
  cp /missiondeck-webhook-config.yaml "$CONFIG_FILE"
  echo "[hermes] Created config with webhook platform (port 8644)"
fi

exec "$@"
