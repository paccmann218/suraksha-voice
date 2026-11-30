# Single-container build for hosting the public demo link (Render, Railway,
# Koyeb, Fly…). Same app as docker-compose.yml, one port.
# Build from the repo root:  docker build -f deploy/single/Dockerfile -t suraksha .
#                            docker run -p 3000:3000 suraksha

FROM node:20-bookworm-slim AS api
WORKDIR /src
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:20-bookworm-slim AS web
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./
RUN npm run build

FROM node:20-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DATA_DIR=/app/data PORT=3000
WORKDIR /app
COPY --from=api /src/node_modules ./api/node_modules
COPY --from=api /src/dist ./api/dist
COPY backend/package.json ./api/package.json
COPY backend/seed ./api/seed
COPY --from=web /src/.next/standalone ./web
COPY --from=web /src/.next/static ./web/.next/static
COPY --from=web /src/public ./web/public
COPY deploy/single/serve.mjs ./serve.mjs
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=4s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "serve.mjs"]
