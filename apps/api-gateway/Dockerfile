FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api-gateway/package.json apps/api-gateway/
RUN npm install --workspaces --include-workspace-root
COPY packages/shared packages/shared
COPY apps/api-gateway apps/api-gateway
RUN npm run build -w @infliq/shared && npm run build -w @infliq/api-gateway

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/api-gateway/dist ./apps/api-gateway/dist
COPY --from=builder /app/apps/api-gateway/package.json ./apps/api-gateway/package.json
EXPOSE 3000
CMD ["node", "apps/api-gateway/dist/server.js"]
