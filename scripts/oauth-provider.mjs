#!/usr/bin/env node
/**
 * OAuth device-code flow for LLM providers.
 *
 * Usage:
 *   node scripts/oauth-provider.mjs claude
 *   node scripts/oauth-provider.mjs openai
 *   node scripts/oauth-provider.mjs openrouter
 *
 * Works on host (opens browser if available) and in Docker (prints URL + code).
 * Writes tokens to both .env and hermes/auth/<provider>.json.
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { createServer } from "http";
import { randomBytes } from "crypto";

const provider = process.argv[2];
if (!provider || !["claude", "openai", "openrouter"].includes(provider)) {
  console.error("Usage: node scripts/oauth-provider.mjs <claude|openai|openrouter>");
  process.exit(1);
}

const AUTH_DIR = new URL("../hermes/auth/", import.meta.url).pathname;
const ENV_FILE = new URL("../.env", import.meta.url).pathname;

if (!existsSync(AUTH_DIR)) mkdirSync(AUTH_DIR, { recursive: true });

// --- Helpers ---

function appendToEnv(key, value) {
  let content = "";
  if (existsSync(ENV_FILE)) {
    content = readFileSync(ENV_FILE, "utf-8");
    // Replace existing key
    const regex = new RegExp(`^${key}=.*$`, "m");
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
      writeFileSync(ENV_FILE, content);
      return;
    }
  }
  writeFileSync(ENV_FILE, content + `\n${key}=${value}\n`);
}

function saveAuthJson(providerName, data) {
  const path = `${AUTH_DIR}${providerName}.json`;
  writeFileSync(path, JSON.stringify(data, null, 2));
  console.log(`  ✓ Saved to hermes/auth/${providerName}.json`);
}

function readLine(prompt) {
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    let data = "";
    process.stdin.setEncoding("utf-8");
    process.stdin.on("data", function handler(chunk) {
      data += chunk;
      if (data.includes("\n")) {
        process.stdin.removeListener("data", handler);
        process.stdin.pause();
        resolve(data.trim());
      }
    });
    process.stdin.resume();
  });
}

async function tryOpenBrowser(url) {
  try {
    const { exec } = await import("child_process");
    const cmd =
      process.platform === "darwin" ? `open "${url}"` :
      process.platform === "win32" ? `start "${url}"` :
      `xdg-open "${url}" 2>/dev/null`;
    exec(cmd);
    return true;
  } catch {
    return false;
  }
}

function waitForCallback(port) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${port}`);
      const code = url.searchParams.get("code");
      const key = url.searchParams.get("key") || url.searchParams.get("api_key");
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body><h2>Authenticated! You can close this tab.</h2></body></html>");
      server.close();
      resolve({ code, key });
    });
    server.listen(port);
  });
}

// --- Provider Flows ---

async function authClaude() {
  console.log("\n  === Claude (Anthropic) OAuth ===\n");
  console.log("  Choose authentication method:\n");
  console.log("  1. Setup code (recommended — uses Claude Code CLI, works in Docker)");
  console.log("  2. API key (from console.anthropic.com)");
  console.log("");

  const method = await readLine("  > ");

  if (method === "1" || method.toLowerCase().includes("setup")) {
    // --- Claude setup-code flow ---
    console.log("");
    console.log("  To generate a setup code, run this on any machine with Claude Code:");
    console.log("");
    console.log("    claude setup-token");
    console.log("");
    console.log("  This creates a one-time token for subscription-based auth.");
    console.log("  It works in headless/Docker environments — no browser needed.");
    console.log("");

    const setupToken = await readLine("  Paste setup token: ");

    if (!setupToken) {
      console.log("  ✗ No token provided.\n");
      return;
    }

    // Store the setup token — Hermes / OpenClaw use this for subscription auth
    appendToEnv("CLAUDE_SETUP_TOKEN", setupToken);
    saveAuthJson("anthropic", {
      type: "setup-token",
      setup_token: setupToken,
      created_at: new Date().toISOString(),
    });
    console.log("  ✓ CLAUDE_SETUP_TOKEN saved to .env");
    console.log("  ✓ Hermes will use this for subscription-authenticated Claude access\n");
  } else {
    // --- Direct API key ---
    console.log("");
    console.log("  Opening Anthropic Console...");

    const authUrl = "https://console.anthropic.com/settings/keys";
    console.log(`  → Visit: ${authUrl}`);
    console.log("  → Create a new API key, then paste it below.\n");

    await tryOpenBrowser(authUrl);

    const key = await readLine("  API Key: ");

    if (!key.startsWith("sk-ant-")) {
      console.log("  ⚠ Key doesn't look like an Anthropic key (expected sk-ant-...), saving anyway.");
    }

    appendToEnv("ANTHROPIC_API_KEY", key);
    saveAuthJson("anthropic", {
      type: "api-key",
      api_key: key,
      created_at: new Date().toISOString(),
    });
    console.log("  ✓ ANTHROPIC_API_KEY saved to .env\n");
  }
}

async function authOpenAI() {
  console.log("\n  === OpenAI OAuth ===\n");
  console.log("  Choose authentication method:\n");
  console.log("  1. Codex OAuth (device-code flow — recommended, works in Docker)");
  console.log("  2. API key (from platform.openai.com)");
  console.log("");

  const method = await readLine("  > ");

  if (method === "2") {
    console.log("");
    console.log("  Visit: https://platform.openai.com/api-keys");
    console.log("  Create a new API key and paste it below.\n");
    await tryOpenBrowser("https://platform.openai.com/api-keys");
    const key = await readLine("  API Key: ");
    appendToEnv("OPENAI_API_KEY", key);
    saveAuthJson("openai", { type: "api-key", api_key: key, created_at: new Date().toISOString() });
    console.log("  ✓ OPENAI_API_KEY saved to .env\n");
    return;
  }

  // Codex OAuth device code flow
  const deviceAuthUrl = "https://auth.openai.com/oauth/device/code";
  const tokenUrl = "https://auth.openai.com/oauth/token";
  const clientId = "DRivsnm2Mu42T3KOpqdtwB3NYviHYzwD"; // OpenAI's public CLI client ID

  console.log("\n  Initiating Codex OAuth device code flow...\n");

  try {
    const deviceRes = await fetch(deviceAuthUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        scope: "openid profile email offline_access",
        audience: "https://api.openai.com/v1",
      }),
    });

    if (!deviceRes.ok) {
      throw new Error(`Device auth failed: ${deviceRes.status}`);
    }

    const device = await deviceRes.json();
    console.log(`  → Visit: ${device.verification_uri_complete || device.verification_uri}`);
    if (device.user_code) {
      console.log(`  → Enter code: ${device.user_code}`);
    }
    console.log(`  → Waiting for authorization (expires in ${Math.floor(device.expires_in / 60)}m)...\n`);

    // Poll for token
    const interval = (device.interval || 5) * 1000;
    const deadline = Date.now() + device.expires_in * 1000;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, interval));

      const tokenRes = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          client_id: clientId,
          device_code: device.device_code,
        }),
      });

      const tokenData = await tokenRes.json();

      if (tokenData.access_token) {
        appendToEnv("OPENAI_API_KEY", tokenData.access_token);
        saveAuthJson("openai", {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          expires_in: tokenData.expires_in,
          created_at: new Date().toISOString(),
        });
        console.log("  ✓ OPENAI_API_KEY saved to .env\n");
        return;
      }

      if (tokenData.error === "authorization_pending") continue;
      if (tokenData.error === "slow_down") {
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      throw new Error(`Token error: ${tokenData.error} - ${tokenData.error_description}`);
    }

    console.log("  ✗ Authorization timed out.\n");
  } catch (err) {
    console.log(`  ⚠ Device code flow failed: ${err.message}`);
    console.log("  Falling back to manual key entry...\n");
    console.log("  Visit: https://platform.openai.com/api-keys");
    console.log("  Create a new API key and paste it below.\n");

    const key = await readLine("  API Key: ");
    appendToEnv("OPENAI_API_KEY", key);
    saveAuthJson("openai", { type: "api-key", api_key: key, created_at: new Date().toISOString() });
    console.log("  ✓ OPENAI_API_KEY saved to .env\n");
  }
}

async function authOpenRouter() {
  console.log("\n  === OpenRouter OAuth ===\n");

  const port = 18921;
  const callbackUrl = `http://localhost:${port}/callback`;

  // OpenRouter PKCE auth
  const authUrl = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}`;

  console.log("  Opening OpenRouter authentication...\n");
  console.log(`  → Visit: ${authUrl}\n`);
  console.log("  → Approve access, then you'll be redirected back.\n");

  const opened = await tryOpenBrowser(authUrl);

  if (opened) {
    console.log("  Waiting for callback...");
    const { code, key } = await Promise.race([
      waitForCallback(port),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 120000)),
    ]).catch(() => ({ code: null, key: null }));

    if (code || key) {
      const apiKey = key || code;
      appendToEnv("OPENROUTER_API_KEY", apiKey);
      saveAuthJson("openrouter", { api_key: apiKey, created_at: new Date().toISOString() });
      console.log("  ✓ OPENROUTER_API_KEY saved to .env\n");
      return;
    }
  }

  // Fallback: manual entry (headless Docker or timeout)
  console.log("  Could not complete browser flow. Manual entry:\n");
  console.log("  Visit: https://openrouter.ai/keys");
  console.log("  Create a new API key and paste it below.\n");

  const key = await readLine("  API Key: ");
  appendToEnv("OPENROUTER_API_KEY", key);
  saveAuthJson("openrouter", { api_key: key, created_at: new Date().toISOString() });
  console.log("  ✓ OPENROUTER_API_KEY saved to .env\n");
}

// --- Main ---

const flows = { claude: authClaude, openai: authOpenAI, openrouter: authOpenRouter };
await flows[provider]();
