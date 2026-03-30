#!/bin/bash
set -e

echo "==========================================="
echo "  MissionDeck Cloud Deployment Setup"
echo "==========================================="
echo ""
echo "This script helps you deploy MissionDeck to:"
echo "  - Convex Cloud (backend — free tier available)"
echo "  - Vercel or Railway (frontend)"
echo ""

# 1. Check if already logged into Convex
echo "[1/5] Checking Convex login..."
if ! npx convex whoami 2>/dev/null; then
  echo "  Not logged in. Running: npx convex login"
  npx convex login
fi
echo ""

# 2. Link or create Convex project
echo "[2/5] Setting up Convex Cloud project..."
echo "  If you haven't created a project yet, select 'create a new project'"
echo ""
npx convex deploy --cmd "echo schema pushed" 2>/dev/null || npx convex init
echo ""

# 3. Set environment variables on Convex Cloud
echo "[3/5] Setting Convex environment variables..."

API_KEY=$(openssl rand -hex 16)
MASTER_KEY=$(openssl rand -hex 32)

echo "  Setting MISSIONDECK_API_KEY..."
npx convex env set MISSIONDECK_API_KEY "$API_KEY" --prod 2>/dev/null || true
echo "  Setting SECRETS_MASTER_KEY..."
npx convex env set SECRETS_MASTER_KEY "$MASTER_KEY" --prod 2>/dev/null || true
echo ""

# 4. Deploy Convex functions + schema
echo "[4/5] Deploying Convex functions to cloud..."
npx convex deploy
echo ""

# 5. Seed demo data (optional)
echo "[5/5] Seeding demo data..."
npx convex run seed:seedDemo --prod || echo "  (Skipped — data may already exist)"
echo ""

echo "==========================================="
echo "  Convex Cloud Setup Complete!"
echo "==========================================="
echo ""
echo "  API Key: $API_KEY"
echo ""
echo "  Next step: Deploy the frontend to Vercel or Railway."
echo ""
echo "  === Vercel ==="
echo "  1. Push this repo to GitHub"
echo "  2. Go to https://vercel.com/new and import the repo"
echo "  3. Set these environment variables in Vercel:"
echo "     NEXT_PUBLIC_CONVEX_URL=<your-convex-cloud-url>"
echo "     CONVEX_URL=<your-convex-cloud-url>"
echo "     MISSIONDECK_API_KEY=$API_KEY"
echo "     SECRETS_MASTER_KEY=$MASTER_KEY"
echo "  4. Deploy!"
echo ""
echo "  === Railway ==="
echo "  1. Push this repo to GitHub"
echo "  2. Go to https://railway.app/new and connect the repo"
echo "  3. Set the same environment variables"
echo "  4. Set PORT=3100 in Railway"
echo "  5. Deploy!"
echo ""
echo "  Your Convex URL can be found at: https://dashboard.convex.dev"
echo ""
