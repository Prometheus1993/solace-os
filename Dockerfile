FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/core/package.json backend/core/
COPY backend/data/package.json backend/data/
COPY backend/server/package.json backend/server/
COPY backend/cli/package.json backend/cli/
COPY frontend/package.json frontend/
COPY desktop/package.json desktop/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w web

FROM node:22-bookworm-slim
# The Garmin login command installs its pinned CLI from a Git repository via uvx.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git sqlite3 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/
WORKDIR /app
COPY --from=build /app/package.json /app/docker-entrypoint.sh ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/backend ./backend
COPY --from=build /app/config ./config
COPY --from=build /app/frontend/dist ./frontend/dist
ENV SOLACE_DEMO=1 SOLACE_WEB_ROOT=/app/frontend/dist HOST=0.0.0.0 PORT=5174
EXPOSE 5174
CMD ["bash", "docker-entrypoint.sh"]
