#!/bin/bash
set -e

echo "==================================="
echo "  MissionDeck Agent Harness Setup"
echo "==================================="
echo ""

# 1. Install dependencies
echo "[1/4] Installing dependencies..."
npm install

# 2. Initialize local Convex
echo ""
echo "[2/4] Initializing local Convex backend..."
echo "  This will push the schema and generate types."
echo "  If prompted, select 'new project' and name it 'missiondeck-agent-harness'."
echo ""
npx convex dev --once

# 3. Generate API key and secrets master key
echo ""
echo "[3/4] Generating keys..."

API_KEY=$(openssl rand -hex 16)
MASTER_KEY=$(openssl rand -hex 32)

# Append to .env.local (created by convex dev --once)
if [ -f .env.local ]; then
  echo "" >> .env.local
fi

# Only add if not already present
grep -q "MISSIONDECK_API_KEY" .env.local 2>/dev/null || echo "MISSIONDECK_API_KEY=$API_KEY" >> .env.local
grep -q "SECRETS_MASTER_KEY" .env.local 2>/dev/null || echo "SECRETS_MASTER_KEY=$MASTER_KEY" >> .env.local

# 4. Seed demo data
echo ""
echo "[4/4] Seeding demo data..."
npx convex run seed:seedDemo || echo "  (Skipped — data may already exist)"

echo ""
echo "==================================="
echo "  Setup Complete!"
echo "==================================="
echo ""
echo "  === Run Modes ==="
echo ""
echo "  Development (foreground, stops when terminal closes):"
echo "    npm run dev"
echo ""
echo "  Background daemon (survives terminal close, auto-restart):"
echo "    npm install -g pm2      # one-time"
echo "    npm run daemon:start    # start in background"
echo "    npm run daemon:logs     # view logs"
echo "    npm run daemon:stop     # stop"
echo "    pm2 startup             # auto-start on reboot"
echo ""
echo "  Docker (includes Hermes agent):"
echo "    npm run setup:hermes    # guided setup with OAuth"
echo ""
echo "  === Connection Info ==="
echo ""
echo "  Dashboard:  http://localhost:3100"
echo "  API:        http://localhost:3100/api"
echo "  API Key:    $API_KEY"
echo ""
echo "  Give your agent these settings:"
echo "    MISSIONDECK_URL=http://localhost:3100/api"
echo "    MISSIONDECK_API_KEY=$API_KEY"
echo ""
