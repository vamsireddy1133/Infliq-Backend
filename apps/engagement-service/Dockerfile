FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/engagement-service/package.json apps/engagement-service/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/engagement-service apps/engagement-service
RUN npm run build -w @infliq/shared && npm run build -w @infliq/engagement-service

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/engagement-service/dist ./apps/engagement-service/dist
COPY --from=builder /app/apps/engagement-service/migrations ./apps/engagement-service/migrations
COPY --from=builder /app/apps/engagement-service/package.json ./apps/engagement-service/package.json
EXPOSE 3005
CMD ["node", "apps/engagement-service/dist/server.js"]
