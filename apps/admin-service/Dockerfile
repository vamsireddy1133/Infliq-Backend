FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/admin-service/package.json apps/admin-service/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/admin-service apps/admin-service
RUN npm run build -w @infliq/shared && npm run build -w @infliq/admin-service

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/admin-service/dist ./apps/admin-service/dist
COPY --from=builder /app/apps/admin-service/migrations ./apps/admin-service/migrations
COPY --from=builder /app/apps/admin-service/package.json ./apps/admin-service/package.json
EXPOSE 3006
CMD ["node", "apps/admin-service/dist/server.js"]
