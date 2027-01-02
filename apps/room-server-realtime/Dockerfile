# The realtime pool's image (ADR-0007 → Deploy only what changed: images), run as a container on
# the realtime VM. Built by release.yml once per affected commit (build context: the repository
# root) and checked on pull requests by ci.yml's `images` job. glibc Node at .node-version's
# version (node-datachannel's prebuilt binary is linux-x64-gnu), pinned by digest; Dependabot
# updates the pin (.github/dependabot.yml).
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /repo
COPY . .
# pnpm at package.json → packageManager, then only this app and the workspace packages it needs.
# `pnpm deploy` gathers the production dependencies; the bundle (build.ts) needs only
# node-datachannel from them.
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.replace(/^pnpm@/, '')")" \
 && pnpm install --frozen-lockfile --filter "@pet-game/room-server-realtime..." \
 && pnpm --filter @pet-game/room-server-realtime build \
 && pnpm --filter @pet-game/room-server-realtime deploy --prod /out

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app
COPY --from=build /out/node_modules/ ./node_modules/
COPY --from=build /repo/apps/room-server-realtime/dist/server/ ./
USER node
CMD ["node", "--enable-source-maps", "main.js"]
