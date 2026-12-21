FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/feed-service/package.json apps/feed-service/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/feed-service apps/feed-service
RUN npm run build -w @infliq/shared && npm run build -w @infliq/feed-service

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/feed-service/dist ./apps/feed-service/dist
COPY --from=builder /app/apps/feed-service/package.json ./apps/feed-service/package.json
EXPOSE 3004
CMD ["node", "apps/feed-service/dist/server.js"]
