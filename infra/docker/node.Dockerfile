# Development image for the API and migrations. Phase 7 pins digests and adds scanning.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY services/api/package.json services/api/
COPY services/worker/package.json services/worker/
RUN npm ci --omit=dev --ignore-scripts -w @apk-analyzer/api -w @apk-analyzer/db -w @apk-analyzer/shared
COPY packages packages
COPY services/api services/api
USER node
CMD ["node", "services/api/src/main.ts"]
