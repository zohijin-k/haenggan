#!/usr/bin/env sh
# .env를 만든다. 이미 있으면 덮어쓰지 않는다. (macOS/Linux)
# 사용법: sh scripts/setup-env.sh [--https]
set -eu

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env가 이미 있어요. 다시 만들려면 지우고 실행하세요." >&2
  exit 1
fi

COOKIE_SECURE=false
if [ "${1:-}" = "--https" ]; then COOKIE_SECURE=true; fi

rand_hex() { openssl rand -hex "$1"; }

DB_PASSWORD="$(rand_hex 24)"
DB_PORT=5432

umask 077
cat > .env <<ENV
POSTGRES_USER=haenggan
POSTGRES_PASSWORD=${DB_PASSWORD}
POSTGRES_DB=haenggan
DATABASE_URL=postgres://haenggan:${DB_PASSWORD}@localhost:${DB_PORT}/haenggan
SESSION_SECRET=$(rand_hex 32)
COOKIE_SECURE=${COOKIE_SECURE}
WEB_PORT=3000
DB_PORT=${DB_PORT}
UPLOAD_DIR=./data/uploads
TRUST_PROXY=false
SEED_HOST_EMAIL=host@haenggan.test
SEED_HOST_PASSWORD=$(rand_hex 8)
SEED_MEMBER_EMAIL=member@haenggan.test
SEED_MEMBER_PASSWORD=$(rand_hex 8)
ENV

echo ".env를 만들었어요 (COOKIE_SECURE=${COOKIE_SECURE}). 예시 계정은 .env의 SEED_* 값이에요."
