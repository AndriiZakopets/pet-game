# The task-14 netcode live server in a container, to measure one 8-player room's CPU on the
# realtime VM and to check node-datachannel (WebRTC) inside a container.
# Build context: prototypes/netcode (deleted by #28; at commit 909decce2e573a107ca5e6e04025c5ff0032569c). Throwaway: prototypes/deploy-spike (task-20).
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY web ./web
COPY live ./live
USER node
CMD ["node", "live/server.mjs"]
