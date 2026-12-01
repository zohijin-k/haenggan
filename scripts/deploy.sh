#!/usr/bin/env bash
# Mac에서 JCloud로 배포한다. 서버에서는 빌드하지 않는다(디스크·메모리 부족).
#   1) buildx로 이미지 빌드(기본 linux/amd64, 서버 uname -m을 보고 맞춘다)
#   2) docker save | gzip → scp → 서버에서 docker load
#   3) compose.prod.yaml로 up(마이그레이션은 app이 시작할 때 적용) → 헬스체크
#
# 접속 정보는 환경변수로만 받는다(저장소에 넣지 않는다):
#   JCLOUD_HOST=s.jedutools.io JCLOUD_PORT=<포트> JCLOUD_KEY=~/.ssh/<키 파일> bash scripts/deploy.sh
# 선택: REMOTE_DIR(기본 haenggan), PLATFORM(강제 지정), DRY_RUN=1(명령만 출력),
#       --seed(배포 뒤 예시 데이터 만들기; 계정은 서버 .env의 SEED_*, 없으면 무작위 비밀번호를 출력)
# APP_PORT 등 서버 설정은 서버의 ~/haenggan/.env에 둔다(docs/deploy.md).
set -euo pipefail

# 서버에서 실행할 "불러오고 띄우기" 스크립트. 서버 없이도 시험할 수 있게 함수로 둔다
# (bash scripts/deploy.sh --print-remote-script <태그> [폴더]).
remote_up_script() {
  local tag="$1" dir="$2"
  cat <<EOF
set -e
cd ~/${dir}
gunzip -c image.tar.gz | docker load
rm -f image.tar.gz
touch .env
PREV=\$(sed -n 's/^APP_IMAGE_TAG=//p' .env)
if grep -q '^APP_IMAGE_TAG=' .env; then sed -i 's/^APP_IMAGE_TAG=.*/APP_IMAGE_TAG=${tag}/' .env; else echo 'APP_IMAGE_TAG=${tag}' >> .env; fi
REPO=\$(sed -n 's/^APP_IMAGE=//p' .env); REPO=\${REPO:-haenggan-app}
docker compose -f compose.prod.yaml up -d --wait
docker compose -f compose.prod.yaml ps
echo "\$(date -u +%Y-%m-%dT%H:%M:%SZ) ${tag} (이전: \${PREV:-없음})" >> deployments.log
# 지금 것과 바로 전 것만 남기고 예전 이미지를 지운다(되돌리기용으로 하나 남김).
docker images "\$REPO" --format '{{.Tag}}' | grep -v -x -e '${tag}' -e "\${PREV:-none}" | xargs -r -I{} docker rmi "\$REPO:{}" || true
docker image prune -f >/dev/null
docker compose -f compose.prod.yaml logs app 2>&1 | grep -m1 '마이그레이션' || true
docker compose -f compose.prod.yaml exec -T app wget -qO- http://127.0.0.1:3000/api/health
echo
EOF
}

if [ "${1:-}" = "--print-remote-script" ]; then
  remote_up_script "${2:?태그를 주세요}" "${3:-haenggan}"
  exit 0
fi

: "${JCLOUD_HOST:?JCLOUD_HOST를 지정해 주세요}"
: "${JCLOUD_PORT:?JCLOUD_PORT를 지정해 주세요}"
: "${JCLOUD_KEY:?JCLOUD_KEY(키 파일 경로)를 지정해 주세요}"
REMOTE_DIR="${REMOTE_DIR:-haenggan}"
RUN_SEED=0
for arg in "$@"; do
  case "$arg" in
    --seed) RUN_SEED=1 ;;
    *) echo "모르는 옵션: $arg" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/.."
SHA="$(git rev-parse --short=12 HEAD)"
if [ -n "$(git status --porcelain)" ]; then
  echo "경고: 커밋하지 않은 변경이 있어요. 이미지는 지금 작업 트리로 만들지만 태그는 ${SHA}예요." >&2
fi
IMAGE="haenggan-app:${SHA}"
TARGET="ubuntu@${JCLOUD_HOST}"
SSH_OPTS=(-i "$JCLOUD_KEY" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30)

run() {
  if [ "${DRY_RUN:-0}" = "1" ]; then printf '[dry-run]'; printf ' %q' "$@"; echo; else "$@"; fi
}
remote() { run ssh "${SSH_OPTS[@]}" -p "$JCLOUD_PORT" "$TARGET" "$1"; }

echo "== 1/5 서버 확인"
if [ -z "${PLATFORM:-}" ]; then
  if [ "${DRY_RUN:-0}" = "1" ]; then ARCH="x86_64"; else ARCH="$(ssh "${SSH_OPTS[@]}" -p "$JCLOUD_PORT" "$TARGET" uname -m)"; fi
  case "$ARCH" in
    x86_64) PLATFORM="linux/amd64" ;;
    aarch64 | arm64) PLATFORM="linux/arm64" ;;
    *) echo "알 수 없는 서버 아키텍처: $ARCH" >&2; exit 1 ;;
  esac
  echo "서버 아키텍처 ${ARCH} → ${PLATFORM}"
fi
remote "df -h / | tail -1; free -h | sed -n 2p; docker --version && docker compose version"

echo "== 2/5 이미지 빌드 (${IMAGE}, ${PLATFORM})"
df -h / | tail -1
run docker buildx build --platform "$PLATFORM" -t "$IMAGE" --load .

echo "== 3/5 이미지 묶기"
TMP="$(mktemp -d)"
trap 'rm -f "$TMP/image.tar.gz"; rmdir "$TMP" 2>/dev/null || true' EXIT
if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "[dry-run] docker save $IMAGE | gzip -1 > $TMP/image.tar.gz"
else
  docker save "$IMAGE" | gzip -1 >"$TMP/image.tar.gz"
  ls -lh "$TMP/image.tar.gz" | awk '{print "크기:", $5}'
fi

echo "== 4/5 서버로 보내기"
remote "mkdir -p ~/${REMOTE_DIR}"
run scp "${SSH_OPTS[@]}" -P "$JCLOUD_PORT" "$TMP/image.tar.gz" compose.prod.yaml "${TARGET}:${REMOTE_DIR}/"

echo "== 5/5 서버에서 불러오고 띄우기 → 마이그레이션 → 헬스체크"
remote "$(remote_up_script "$SHA" "$REMOTE_DIR")"
if [ "$RUN_SEED" = "1" ]; then
  remote "cd ~/${REMOTE_DIR} && docker compose -f compose.prod.yaml run --rm app npm run seed"
fi

if [ "${DRY_RUN:-0}" = "1" ]; then
  APP_PORT_REMOTE=80
else
  APP_PORT_REMOTE="$(ssh "${SSH_OPTS[@]}" -p "$JCLOUD_PORT" "$TARGET" "sed -n 's/^APP_PORT=//p' ~/${REMOTE_DIR}/.env")"
fi
APP_PORT_REMOTE="${APP_PORT_REMOTE:-80}"
echo "외부에서 확인: http://${JCLOUD_HOST}:${APP_PORT_REMOTE}/api/health"
if [ "${DRY_RUN:-0}" != "1" ]; then
  curl -fsS --max-time 5 "http://${JCLOUD_HOST}:${APP_PORT_REMOTE}/api/health" && echo ||
    echo "밖에서는 아직 닿지 않아요. 열린 포트·주소를 확인해 주세요(docs/deploy.md '문제가 생겼을 때')."
fi
echo "배포한 커밋: ${SHA}"
