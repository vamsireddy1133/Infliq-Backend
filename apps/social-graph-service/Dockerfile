FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/social-graph-service/package.json apps/social-graph-service/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/social-graph-service apps/social-graph-service
RUN npm run build -w @infliq/shared && npm run build -w @infliq/social-graph-service

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/social-graph-service/dist ./apps/social-graph-service/dist
COPY --from=builder /app/apps/social-graph-service/migrations ./apps/social-graph-service/migrations
COPY --from=builder /app/apps/social-graph-service/package.json ./apps/social-graph-service/package.json
EXPOSE 3002
CMD ["node", "apps/social-graph-service/dist/server.js"]
