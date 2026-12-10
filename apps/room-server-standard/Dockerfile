# The standard pool's image (ADR-0007 → Deploy only what changed: images), deployed to Cloud Run
# `room-standard`. Built by release.yml once per affected commit (build context: the repository
# root) and checked on pull requests by ci.yml's `images` job. glibc Node at .node-version's
# version, pinned by digest; Dependabot updates the pin (.github/dependabot.yml).
FROM node:26.14.0-trixie-slim@sha256:978934d865338a577408d699044dc4a7adfad546af0114143d72c00589645247 AS build
WORKDIR /repo
COPY . .
# pnpm at package.json → packageManager, then only this app and the workspace packages it needs.
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.replace(/^pnpm@/, '')")" \
 && pnpm install --frozen-lockfile --filter "@pet-game/room-server-standard..." \
 && pnpm --filter @pet-game/room-server-standard build

FROM node:26.14.0-trixie-slim@sha256:978934d865338a577408d699044dc4a7adfad546af0114143d72c00589645247
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
WORKDIR /app
# One bundled file (build.ts): no node_modules.
COPY --from=build /repo/apps/room-server-standard/dist/server/ ./
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "main.js"]
