FROM node:22-slim AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_* vars must exist at build time for Next.js to inline them
# NEXT_PUBLIC_ is inlined at build time and runs in the BROWSER,
# so it must be a URL the user's browser can reach (localhost, not host.docker.internal)
ARG NEXT_PUBLIC_CONVEX_URL=http://localhost:3210
ENV NEXT_PUBLIC_CONVEX_URL=$NEXT_PUBLIC_CONVEX_URL
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
EXPOSE 3100
ENV PORT=3100
CMD ["node", "server.js"]
