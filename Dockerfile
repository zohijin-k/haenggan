# syntax=docker/dockerfile:1
# 행간 웹 이미지: Next.js standalone 출력을 쓰는 다단계 빌드.
# 서버가 시작될 때 instrumentation.ts가 drizzle/의 마이그레이션을 적용한다.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# 시드 실행 파일(dist/seed.cjs)도 함께 묶는다. 실행 이미지에는 TypeScript 도구가 없다.
RUN npm run build && node scripts/run-seed.mjs --build-only

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads \
    NPM_CONFIG_UPDATE_NOTIFIER=false
# root가 아닌 사용자로 실행한다. 업로드 볼륨은 처음 붙을 때 이 디렉터리의 소유자를 물려받는다.
RUN addgroup -S app && adduser -S app -G app && mkdir -p /data/uploads && chown app:app /data/uploads
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/drizzle ./drizzle
# 시드: npm run seed → scripts/run-seed.mjs → dist/seed.cjs (책은 seed/bombom.epub)
COPY --from=build --chown=app:app /app/package.json ./package.json
COPY --from=build --chown=app:app /app/dist/seed.cjs ./dist/seed.cjs
COPY --from=build --chown=app:app /app/scripts/run-seed.mjs /app/scripts/docker-entrypoint.sh ./scripts/
COPY --from=build --chown=app:app /app/seed/bombom.epub ./seed/bombom.epub
USER app
EXPOSE 3000
ENTRYPOINT ["sh", "/app/scripts/docker-entrypoint.sh"]
CMD ["node", "server.js"]
