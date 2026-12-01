# 행간 (haenggan)

소규모 모임이 같은 전자책을 함께 읽으며 밑줄과 메모를 나누는 웹 서비스. 각자 읽은 만큼만 남의 메모가 보이고,
안 읽은 부분의 메모는 서버가 내려주지 않는다.

- 배포 주소: http://s.jedutools.io:24025
- 테스트 계정(방장·멤버): LMS에 기재

## 사용 기술

Next.js 14(App Router) · React 18 · Tailwind CSS 3 · epub.js · PostgreSQL 17 · Drizzle ORM · Docker Compose · Vitest · Playwright · Node 22

## 실행 조건

| 항목 | 조건 |
|---|---|
| Docker | Docker Engine(또는 Docker Desktop)과 Compose v2 이상(`docker compose` 명령, `up --wait` 지원). 확인한 버전: Mac Docker 29.9 + Compose 5.7, 서버 Ubuntu 24.04 + Docker 29.10 |
| 아키텍처 | linux/amd64, linux/arm64 모두 빌드된다(Apple Silicon 확인) |
| 비어 있어야 하는 포트 | **3000**(웹, `WEB_PORT`로 변경), **5432**(DB, `127.0.0.1`에만 열림, `DB_PORT`로 변경). 통합 테스트를 돌릴 때만 **54329**(테스트 DB) |
| 디스크·메모리 | 이미지 빌드에 여유 디스크 수 GB, 빌드 컨테이너 메모리 768MB 이상(512MB에서는 실패, 실측은 [docs/deploy.md](docs/deploy.md) 9절) |
| 호스트 개발(`npm run dev`, 테스트) | **Node 22**(`.nvmrc`, `package.json` `engines`가 `>=22 <23`), npm. E2E는 Playwright Chromium |

## 설치·실행

Docker Desktop만 있으면 된다. `.env`를 만들 필요가 없다.

```sh
git clone https://github.com/zohijin-k/haenggan.git
cd haenggan
docker compose up -d
docker compose run --rm app npm run seed
```

시드가 끝나면 마지막에 방장·멤버 계정의 이메일과 비밀번호가 출력된다(비밀번호는 이 출력에만 나온다).
그 계정으로 http://localhost:3000 에 로그인한다.

DB 비밀번호와 세션 서명 키는 처음 뜰 때 `secrets` 서비스가 무작위로 만들어 볼륨에 둔다(저장소에 비밀값 없음).
환경변수를 바꾸려면 `sh scripts/setup-env.sh`(Windows: `powershell -ExecutionPolicy Bypass -File scripts/setup-env.ps1`)로
`.env`를 만든다.

## 환경변수

키와 설명은 [.env.example](.env.example)에 있다(값은 넣지 않음). `setup-env.sh`가 이 파일을 바탕으로 `.env`를 만든다.
"compose"는 `docker compose up`으로 띄울 때, "호스트"는 `npm run dev`·`npm run seed`·테스트를 호스트에서 돌릴 때다.

| 키 | 필수 여부 | 기본값 | 설명 |
|---|---|---|---|
| `POSTGRES_USER` | 선택 | `haenggan` | PostgreSQL 계정 이름 |
| `POSTGRES_PASSWORD` | compose 선택, 호스트 개발 필수 | 비우면 `secrets` 서비스가 무작위로 만듦 | DB 비밀번호. 호스트 개발 때는 `DATABASE_URL`과 같은 값으로, compose를 처음 띄우기 전에 채운다 |
| `POSTGRES_DB` | 선택 | `haenggan` | DB 이름 |
| `DATABASE_URL` | 호스트에서만 필수 | 없음(compose 안의 app은 secrets 볼륨에서 만든다) | `postgres://사용자:비밀번호@localhost:${DB_PORT}/DB이름` |
| `SESSION_SECRET` | compose 선택, 호스트 필수 | 비우면 `secrets` 서비스가 무작위로 만듦 | 세션 쿠키 서명 키. 32자 이상 |
| `COOKIE_SECURE` | 선택 | `false` | HTTPS로 서비스할 때만 `true`. HTTP에서 `true`면 로그인이 안 된다 |
| `TRUST_PROXY` | 선택 | `false` | 앞에 리버스 프록시가 있을 때만 `true`(`X-Forwarded-For`를 믿음, 로그인 횟수 제한의 IP 판단) |
| `WEB_PORT` | 선택 | `3000` | 호스트에 여는 웹 포트 |
| `DB_PORT` | 선택 | `5432` | 호스트 `127.0.0.1`에 여는 DB 포트 |
| `UPLOAD_DIR` | 선택 | `./data/uploads`(compose 안에서는 `/data/uploads` 볼륨) | 업로드한 EPUB·표지를 둘 곳 |
| `SEED_HOST_EMAIL`, `SEED_HOST_PASSWORD` | 선택(`npm run seed`) | `host@haenggan.test`, 비밀번호는 무작위로 만들어 출력 | 예시 데이터의 방장 테스트 계정. 비밀번호 8자 이상 |
| `SEED_MEMBER_EMAIL`, `SEED_MEMBER_PASSWORD` | 선택(`npm run seed`) | `member@haenggan.test`, 비밀번호는 무작위로 만들어 출력 | 예시 데이터의 멤버 테스트 계정. 비밀번호 8자 이상 |

배포 서버(`compose.prod.yaml`)는 위 키 대신 `APP_PORT`(기본 80)·`APP_IMAGE_TAG`·`SEED_*`를 서버의 `.env`에 둔다([docs/deploy.md](docs/deploy.md) 3절).

## DB 초기화·예시 데이터

**자동 마이그레이션.** 스키마는 `drizzle/`의 SQL 마이그레이션 파일이다. app이 시작할 때(`instrumentation.ts`)와 시드를 돌릴 때
아직 적용하지 않은 마이그레이션을 적용한다(동시에 돌아도 한 번만 적용). 따로 명령을 실행할 필요가 없다.

**예시 데이터.** `docker compose run --rm app npm run seed`(호스트에서 `npm run dev`로 띄웠으면 `npm run seed`)는
방장·멤버 계정과 읽는 중인 「봄·봄」 모임 하나를 만든다. 방장은 구간 1까지, 멤버는 구간 3까지 읽었고 각자 그 구간에 메모가 하나씩 있다.
방장으로 로그인하면 구간 1에서 멤버의 구간 3 메모가 보이지 않고, 목차에서 구간 3으로 가면 나타난다.
`SEED_*`가 있으면 그 값으로 계정을 만들고, 없으면 위 기본 이메일과 무작위 비밀번호로 만들어 출력한다.
여러 번 실행해도 중복으로 생기지 않으며, 이미 있는 계정의 비밀번호는 `SEED_*_PASSWORD`가 있을 때만 바꾼다.

**처음 상태로(DB·업로드·비밀값 전부).**

```sh
docker compose down -v                      # 컨테이너와 볼륨(pgdata, uploads, secrets)을 지운다
docker compose up -d
docker compose run --rm app npm run seed    # 새 계정 비밀번호가 다시 출력된다
```

`down -v`는 가입한 계정·모임·메모와 DB 비밀번호·세션 키를 모두 지운다. 시드 비밀번호를 잊었을 때도 이렇게 한다.

**예시 모임만 되돌리기.**

```sh
docker compose run --rm app npm run seed -- --reset
```

예시 모임(멤버십·진행 위치·밑줄·책 파일)을 지우고 처음 상태로 다시 만든다. 계정과 다른 모임은 그대로다.
진행 위치는 앞으로만 가므로 읽은 위치를 되돌리려면 이렇게 다시 만든다.

## 테스트

```sh
nvm use && npm ci                               # 호스트 준비(Node 22)
npm run typecheck && npm run lint
npm test                                        # 단위
npm run db:test:up && npm run test:int          # 통합: 테스트 DB(127.0.0.1:54329, tmpfs)에 붙는다
docker compose up -d --wait && npm run test:e2e # E2E: Playwright. 처음 한 번 npx playwright install chromium
```

## 시연용 전자책 출처

`seed/bombom.epub`은 김유정 「봄·봄」(1935, 퍼블릭 도메인)의 한국어 위키문헌 본문
([리비전 458652](https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652))으로 만들었다.
위키문헌 본문은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)(저작자: 위키문헌 기여자)이며 이 EPUB도 같은 조건으로 배포한다.
원작에는 장 구분이 없어 문단 경계에서 5개 구간으로 나누고 "구간 1~5" 제목을 붙였다. 본문 문장은 고치지 않았다.
