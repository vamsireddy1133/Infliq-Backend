FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/post-media-service/package.json apps/post-media-service/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/post-media-service apps/post-media-service
RUN npm run build -w @infliq/shared && npm run build -w @infliq/post-media-service

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/post-media-service/dist ./apps/post-media-service/dist
COPY --from=builder /app/apps/post-media-service/migrations ./apps/post-media-service/migrations
COPY --from=builder /app/apps/post-media-service/package.json ./apps/post-media-service/package.json
EXPOSE 3003
CMD ["node", "apps/post-media-service/dist/server.js"]
