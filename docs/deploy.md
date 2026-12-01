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

## 5. 리허설 기록

| 항목 | 값 |
|---|---|
| 날짜 | |
| 배포 커밋 SHA | |
| JCloud 주소 | |
| OS / CPU / 메모리 | |
| `COOKIE_SECURE` | |
| 다른 컴퓨터 접속 확인 | |
| 문제와 해결 | |
