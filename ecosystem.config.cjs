module.exports = {
  apps: [
    {
      name: "missiondeck",
      script: "node_modules/.bin/next",
      args: "start -p 3100",
      env: { NODE_ENV: "production" },
      max_restarts: 10,
      restart_delay: 3000,
    },
    {
      name: "convex-dev",
      script: "npx",
      args: "convex dev",
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
    },
  ],
};
