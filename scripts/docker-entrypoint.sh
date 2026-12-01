#!/bin/sh
# app 컨테이너 진입점. 환경변수로 비밀값을 받지 않았으면 secrets 볼륨의 파일에서 읽는다(compose의 secrets 서비스).
set -e
if [ -z "$SESSION_SECRET" ] && [ -r /secrets/session_secret ]; then
  SESSION_SECRET="$(cat /secrets/session_secret)"
  export SESSION_SECRET
fi
if [ -z "$DATABASE_URL" ] && [ -r /secrets/db_password ]; then
  DATABASE_URL="postgres://${POSTGRES_USER:-haenggan}:$(cat /secrets/db_password)@${DB_HOST:-db}:5432/${POSTGRES_DB:-haenggan}"
  export DATABASE_URL
fi
exec "$@"
