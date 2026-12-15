# One build, two images:  docker build --target store|agent .
FROM node:24-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY agent/package.json agent/
COPY admin-ui/package.json admin-ui/

FROM base AS build
RUN npm ci
COPY . .
RUN npm run build

FROM base AS store
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspaces=false && npm cache clean --force
COPY --from=build /app/dist dist
COPY --from=build /app/admin-ui/dist admin-ui/dist
COPY public public
COPY --chown=node data data
RUN mkdir -p data/dynamic && chown node data/dynamic
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]

FROM base AS agent
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspace=agent && npm cache clean --force
COPY --from=build /app/agent/dist agent/dist
USER node
EXPOSE 3001
CMD ["node", "agent/dist/main.js"]
