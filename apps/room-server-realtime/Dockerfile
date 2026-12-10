# The realtime pool's image (ADR-0007 → Deploy only what changed: images), run as a container on
# the realtime VM. Built by release.yml once per affected commit (build context: the repository
# root) and checked on pull requests by ci.yml's `images` job. glibc Node at .node-version's
# version (node-datachannel's prebuilt binary is linux-x64-gnu), pinned by digest; Dependabot
# updates the pin (.github/dependabot.yml).
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build
WORKDIR /repo
COPY . .
# pnpm at package.json → packageManager, then only this app and the workspace packages it needs.
# `pnpm deploy` gathers the production dependencies; the bundle (build.ts) needs only
# node-datachannel from them.
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.replace(/^pnpm@/, '')")" \
 && pnpm install --frozen-lockfile --filter "@pet-game/room-server-realtime..." \
 && pnpm --filter @pet-game/room-server-realtime build \
 && pnpm --filter @pet-game/room-server-realtime deploy --prod /out

FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app
COPY --from=build /out/node_modules/ ./node_modules/
COPY --from=build /repo/apps/room-server-realtime/dist/server/ ./
USER node
CMD ["node", "--enable-source-maps", "main.js"]
