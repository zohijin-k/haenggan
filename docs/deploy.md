# 행간 배포 (JCloud)

로컬과 같은 `compose.yaml`로 JCloud 서버에 web + db를 띄운다. 이 문서는 12/4–5 리허설 전에 정한 추천안이며,
JCloud 접속 정보를 받은 뒤 실제 수치(OS, CPU, 메모리, 포트)를 채워 넣는다.

## 1. 결정 사항

### 1-1. amd64 빌드: 서버에서 직접 빌드 (추천)

| 방식 | 장점 | 단점 |
|---|---|---|
| **서버에서 `docker compose up -d --build`** | 로컬과 같은 명령, 아키텍처 변환 없음, 레지스트리 불필요 | 서버 메모리 2GB 이상 필요(부족하면 스왑 추가), 서버에 소스가 있어야 함 |
| Mac에서 `docker buildx build --platform linux/amd64` 후 `docker save \| ssh docker load` | 서버는 실행만 함 | arm64 Mac에서 QEMU 에뮬레이션이라 Next 빌드가 느리고 메모리를 많이 씀, 이미지(수백 MB)를 매번 전송 |

의존성은 모두 순수 JS(bcryptjs, pg)라 어느 방식이든 네이티브 모듈 문제는 없다.

**빌드 메모리 실측 (2026-12-01, Mac Docker Desktop, linux/arm64 컨테이너, 8 CPU):**
빌드 단계와 같은 의존성 이미지에서 `npm run build`를 메모리 상한을 바꿔 가며 실행했다(스왑 없음, `--memory-swap`=상한).

| 컨테이너 메모리 상한 | 결과 | cgroup `memory.peak` | 시간 |
|---|---|---|---|
| 4GB | 성공 | 740MB | 80초 |
| 1GB | 성공 | 623MB | 33초 |
| 768MB | 성공 | 608MB | 31초 |
| 512MB | **실패** (Next.js build worker SIGABRT, V8 메모리 부족) | - | - |

- 프로세스별 RSS 합계는 약 1.3GB로 나오지만, 워커끼리 공유하는 페이지를 중복으로 센 값이라 실제 사용량은 cgroup 값이다.
- 실행 중 메모리: web 약 39MB, db 약 31MB(가입 몇 건 상태).
- 따라서 서버 빌드에는 **빌드 컨테이너에 줄 수 있는 메모리가 768MB 이상**, 여유를 두어 1GB 이상 필요하다.
  OS·db와 함께 쓰면 서버 전체 메모리 2GB 이상을 권장하고, 그보다 작으면 스왑 2GB를 추가하거나 아래 예비안을 쓴다.

### 1-1-1. 예비안: Mac에서 amd64 이미지를 만들어 옮기기

서버 메모리가 부족해 서버 빌드가 실패하면 쓴다. 2026-12-01에 Mac(Apple Silicon)에서 확인:
빌드 121초(QEMU 에뮬레이션), 이미지 81MB, `docker save | gzip` 결과 77MB, 에뮬레이션 실행 시 `process.arch`가 `x64`.

```sh
# Mac에서 (haenggan 디렉터리, 배포할 커밋이 체크아웃된 상태)
df -h /                                   # 여유 공간 확인(빌드 캐시 포함 수 GB 필요)
docker buildx build --platform linux/amd64 -t haenggan-web:amd64 --load .
docker save haenggan-web:amd64 | gzip -1 > /tmp/haenggan-web-amd64.tar.gz
scp /tmp/haenggan-web-amd64.tar.gz <user>@<jcloud-host>:~/

# 서버에서
docker load < ~/haenggan-web-amd64.tar.gz
docker tag haenggan-web:amd64 haenggan-web:local     # compose.yaml의 web 이미지 이름
docker compose up -d --no-build                      # 빌드 없이 받은 이미지로 실행
```

- 서버에는 이미지 말고도 `compose.yaml`, `.env`가 필요하다(소스 전달은 위 `git archive` 방법).
- 서버가 이미 arm64면 `--platform linux/arm64`로 바꾼다(`uname -m`으로 확인).

**소스 전달:** GitHub push는 별도 지시 전까지 하지 않으므로, 커밋된 상태를 그대로 묶어 보낸다.

```sh
# Mac에서: 지금 커밋을 tar로 묶어 서버로 보낸다(.env, node_modules, 업로드 파일은 들어가지 않음).
git archive --format=tar.gz -o /tmp/haenggan.tar.gz HEAD
scp /tmp/haenggan.tar.gz <user>@<jcloud-host>:~/
# 서버에서
mkdir -p ~/haenggan && tar -xzf ~/haenggan.tar.gz -C ~/haenggan
```

push가 허용된 뒤에는 서버에서 `git clone` / `git pull`로 바꾼다. 어느 쪽이든 배포한 커밋 SHA를 기록한다
(`git archive`로 보낼 때는 Mac에서 `git rev-parse HEAD`).

### 1-2. `COOKIE_SECURE`

| JCloud 접속 주소 | `COOKIE_SECURE` | 이유 |
|---|---|---|
| `http://<IP>:<포트>` (HTTP만) | `false` | `Secure` 쿠키는 HTTP에서 저장되지 않아 로그인이 안 된다 |
| `https://<도메인>` (HTTPS) | `true` | 쿠키가 암호화된 연결로만 오간다 |

- HTTP로 리허설할 때도 쿠키는 httpOnly·SameSite=Lax·서명이 유지된다. 다만 네트워크 구간에서 쿠키가 평문으로 보일 수 있어,
  보고서의 제한사항에 적는다.
- 도메인을 쓸 수 있고 80/443이 열리면 compose에 Caddy(자동 HTTPS)를 추가하고 `true`로 바꾸는 것을 추천한다.
  도메인이 없으면 Let's Encrypt 인증서를 받을 수 없으므로 HTTP로 간다.
- `scripts/setup-env.sh --https`로 `.env`를 만들면 `true`, 옵션 없이 만들면 `false`가 들어간다.

## 2. 서버 준비 (한 번만)

1. Docker Engine과 compose 플러그인 설치 확인: `docker version`, `docker compose version`
2. 메모리 확인: `free -h`. 2GB 미만이면 빌드 전에 스왑 2GB를 추가한다.
3. 방화벽/보안그룹에서 웹 포트(`WEB_PORT`, 기본 3000)만 연다. DB 포트는 열지 않는다(compose가 127.0.0.1에만 묶음).
4. 소스를 받은 디렉터리에서 `.env` 생성: `sh scripts/setup-env.sh` (HTTPS면 `--https`)
   - `WEB_PORT`를 JCloud에서 열린 포트로 바꾼다.
   - `.env`는 서버에만 있고 저장소에는 없다.

## 3. 배포·확인

```sh
docker compose up -d --build
docker compose ps                       # web, db 모두 running / db healthy
docker compose logs web | grep 마이그레이션   # "[행간] DB 마이그레이션 적용 완료"
curl -s http://127.0.0.1:${WEB_PORT}/api/auth/me    # {"error":{"code":"UNAUTHENTICATED",...}}
```

다른 컴퓨터(서버 밖)의 브라우저에서 확인한다.

1. `http://<JCloud 주소>:<포트>/` → 로그인 화면으로 이동
2. 회원가입 → 내 서재 → 글씨체 변경 → 새로고침 후에도 유지
3. 로그아웃 → 다시 로그인
4. 개발자 도구 Network 탭에서 API 요청이 `localhost`가 아니라 JCloud 주소로 가는지 확인
   (모든 API 호출은 같은 출처의 상대 경로 `/api/...`라서 배포 주소를 그대로 쓴다)

## 4. 운영

- 새 버전 반영: 소스를 다시 받은 뒤 `docker compose up -d --build`. 마이그레이션은 web이 시작할 때 자동으로 적용된다.
- 로그: `docker compose logs -f web`
- DB 백업: `docker compose exec db pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > backup.sql`
- 업로드 파일은 `uploads` 볼륨, DB는 `pgdata` 볼륨에 있다. `docker compose down`은 볼륨을 지우지 않는다.
  `down -v`는 데이터를 모두 지우므로 쓰지 않는다.

## 5. 디스크 관리

빌드는 디스크를 많이 쓴다(2026-12-01 이 Mac에서 빌드 몇 번 만에 빌드 캐시 5.3GB). 디스크가 가득 차면
Docker 내부 DB가 깨질 수 있어서(실제로 겪음, Docker Desktop 초기화가 필요했다) 큰 작업 전에는 여유 공간을 먼저 확인한다.

```sh
# 큰 작업(이미지 빌드, npm install, Playwright 브라우저 설치) 전에
df -h /                      # 남은 공간. 10GB 미만이면 먼저 정리
docker system df             # 이미지·컨테이너·볼륨·빌드 캐시가 차지하는 양

# 빌드 후 정리 (실행 중인 컨테이너와 볼륨은 지우지 않는다)
docker builder prune -f      # 빌드 캐시 전부. 다음 빌드는 처음부터 다시 받는다
docker image prune -f        # 태그 없는(dangling) 이미지
docker image rm haenggan-web:amd64   # 예비안으로 만든 이미지를 다 옮긴 뒤
rm -f /tmp/haenggan-web-amd64.tar.gz /tmp/haenggan.tar.gz
```

- Mac의 Docker Desktop은 정리한 공간을 macOS에 바로 돌려주지 않는다(2026-12-01: Docker 안에서 5.26GB를 비웠지만 `df -h /`는 그대로). Docker 안의 여유는 `docker system df`로 본다.
- `docker system prune -a --volumes`는 **볼륨(DB 데이터, 업로드 파일)까지 지우므로 쓰지 않는다.**
- 서버에서는 배포 직후 `docker builder prune -f`와 `docker image prune -f`를 실행한다.

## 6. 리허설 기록

| 항목 | 값 |
|---|---|
| 날짜 | |
| 배포 커밋 SHA | |
| JCloud 주소 | |
| OS / CPU / 메모리 | |
| `COOKIE_SECURE` | |
| 다른 컴퓨터 접속 확인 | |
| 문제와 해결 | |
