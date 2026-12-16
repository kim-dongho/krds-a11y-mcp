# Chromium 내장 MCP Streamable HTTP 서버 이미지
# 사용 예:
#   docker build -t krds-a11y-mcp .
#   docker run --rm -p 3100:3100 krds-a11y-mcp
FROM node:22-bookworm-slim AS builder

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json tsup.config.ts ./
RUN pnpm install --frozen-lockfile

COPY src ./src
COPY templates ./templates
RUN pnpm build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3100

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml NOTICE CHANGELOG.md ./
RUN pnpm install --frozen-lockfile --prod \
    && pnpm add playwright @axe-core/playwright \
    && pnpm exec playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/dist ./dist
COPY templates ./templates

EXPOSE 3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3100) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js", "serve", "--host", "0.0.0.0", "--port", "3100"]
