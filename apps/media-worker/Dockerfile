FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/media-worker/package.json apps/media-worker/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/media-worker apps/media-worker
RUN npm run build -w @infliq/shared && npm run build -w @infliq/media-worker

FROM node:22-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/media-worker/dist ./apps/media-worker/dist
COPY --from=builder /app/apps/media-worker/package.json ./apps/media-worker/package.json
CMD ["node", "apps/media-worker/dist/index.js"]
