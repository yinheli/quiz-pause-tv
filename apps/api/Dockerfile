FROM oven/bun:1.4.4 AS runtime

WORKDIR /app
ENV NODE_ENV=production TZ=UTC PORT=8787

COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/site/package.json apps/site/
COPY apps/console/package.json apps/console/
COPY apps/wx/package.json apps/wx/
COPY packages/shared/package.json packages/shared/
COPY packages/rules/package.json packages/rules/
COPY packages/quiz-bank/package.json packages/quiz-bank/

RUN bun install --frozen-lockfile --production

COPY packages/shared packages/shared
COPY packages/rules packages/rules
COPY packages/quiz-bank packages/quiz-bank
COPY apps/api apps/api

RUN useradd --system --uid 10001 --create-home --shell /usr/sbin/nologin quizpause

USER quizpause
EXPOSE 8787

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || '8787') + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "bun run apps/api/src/migrate.ts && if [ \"${RUN_SEED:-0}\" = \"1\" ]; then bun run apps/api/src/seed.ts; fi && exec bun run apps/api/src/index.ts"]
