FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --ignore-scripts=false

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
# bubblewrap 提供内核级沙箱隔离；没有它时平台会自动降级并在界面标注
RUN apt-get update \
  && apt-get install -y --no-install-recommends bubblewrap ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/src/lib/sandbox/build-script.mjs ./src/lib/sandbox/build-script.mjs
COPY --from=build /app/src/lib/app-data/sqlite-worker.mjs ./src/lib/app-data/sqlite-worker.mjs
COPY --from=build /app/next.config.ts ./next.config.ts
RUN mkdir -p /data
EXPOSE 3000
CMD ["npm", "run", "start"]
