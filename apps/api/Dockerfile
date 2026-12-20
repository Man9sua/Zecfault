FROM node:22-bookworm-slim AS build
WORKDIR /studio
COPY . .
RUN npm ci --no-audit --no-fund && npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /studio
ENV NODE_ENV=production STUDIO_CONTAINER=1
COPY --from=build /studio/package.json ./
COPY --from=build /studio/node_modules ./node_modules
COPY --from=build /studio/dist ./dist
RUN mkdir -m 700 /studio/.studio && chown node:node /studio/.studio
USER node
EXPOSE 3001
CMD ["node","dist/apps/api/src/server.js"]
