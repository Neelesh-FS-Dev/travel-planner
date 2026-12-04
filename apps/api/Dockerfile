# Build from the repository root:  docker build -f apps/api/Dockerfile -t travel-api .
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/contract/package.json packages/contract/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @travel/contract --workspace @travel/api --include-workspace-root=false
COPY packages/contract packages/contract
COPY apps/api apps/api
RUN npm run build -w @travel/contract && npm run build -w @travel/api

FROM node:22-slim AS run
ENV NODE_ENV=production
WORKDIR /srv
# Runs as the unprivileged `node` user that ships with the image.
# Workspace packages are symlinks (node_modules/@travel/* -> packages/*), so keep the same relative layout.
COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/packages/contract/dist ./packages/contract/dist
COPY --from=build --chown=node:node /repo/packages/contract/package.json ./packages/contract/package.json
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=build --chown=node:node /repo/apps/api/drizzle ./drizzle
COPY --from=build --chown=node:node /repo/apps/api/package.json ./package.json
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
