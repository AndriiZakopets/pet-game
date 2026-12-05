# Spike room server image (both pools). Throwaway: prototypes/deploy-spike (task-20).
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
ENV PORT=8080 STORE_DIR=/tmp/store
USER node
CMD ["node", "src/server.mjs"]
