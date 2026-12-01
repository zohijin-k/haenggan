# 행간 (haenggan)

**소규모 모임이 같은 전자책을 함께 읽으며 밑줄과 메모를 나누되, 각자 읽은 만큼만 남의 메모가 보이는 웹 서비스.**
안 읽은 부분의 메모는 서버가 내려주지 않으므로 화면을 고쳐도 스포일러를 볼 수 없다.

| 항목 | 내용 |
|---|---|
| 배포 주소 | http://s.jedutools.io:24025 |
| 테스트 계정(방장·멤버) | 제출 시 LMS에 기재 |
| 보고서 | 제출 시 추가 |
| 설계 | [docs/design.md](docs/design.md) |
| 배포 절차 | [docs/deploy.md](docs/deploy.md) |
| 시연 영상 | 저장소에 넣지 않음(`npm run demo`로 다시 만들 수 있음), 제출 시 LMS에 기재 |

## 핵심 기능

- 이메일·비밀번호 회원가입과 로그인(30일 세션), 메모 글씨체를 계정 설정으로 선택
- EPUB을 올려 모임 만들기, 6자리 초대 코드와 초대 링크(`/join/{코드}`, 로그인 뒤 참가 화면으로 돌아옴)
- 모임마다 닉네임과 6색 중 하나의 밑줄 색, 정원 6명
- EPUB 읽기(쪽 넘김·목차), 문장을 골라 밑줄과 메모, 내 메모 고치기·지우기
- **스포일러 방지:** 남의 메모는 그 메모의 끝 위치가 내 진행 위치 이하일 때만 서버가 내려준다. 진행 위치는 앞으로만 간다
- 모임 상태 `모집 중 → 읽는 중 → 완독`(방장만, 되돌릴 수 없음), 완독하면 읽기 전용
- 나가기: 내 메모는 이름 없는 회색("나간 멤버")으로 남고 누구도 고칠 수 없음

## 기술 스택

Next.js 14(App Router, Route Handlers) · React 18 · Tailwind CSS 3 · epub.js · PostgreSQL 17 · Drizzle ORM · bcryptjs ·
Docker Compose · Vitest · Playwright · Node 22(`.nvmrc`)

## 구조

```mermaid
flowchart LR
  subgraph B["브라우저"]
    UI["Next.js 화면 (React)"]
    R["epub.js 리더 (sandbox iframe)"]
  end
  subgraph S["app 컨테이너 (Next.js standalone)"]
    MW["미들웨어: 쿠키 서명 확인"]
    API["Route Handlers /api/*"]
    SV["서비스: 권한·상태·스포일러 규칙, 트랜잭션"]
  end
  DB[("PostgreSQL")]
  FS[("업로드 볼륨 /data/uploads")]
  UI -- "fetch /api (같은 출처, httpOnly 쿠키)" --> MW --> API --> SV
  SV --> DB
  SV --> FS
  R -- "책 파일(멤버만)" --> API
```

```mermaid
erDiagram
  users ||--o{ auth_sessions : "로그인 세션"
  users ||--o{ memberships : "참가"
  users ||--o{ groups : "방장"
  users ||--o{ books : "올림"
  books ||--|| groups : "모임의 책"
  groups ||--o{ memberships : "멤버(최대 6)"
  groups ||--o{ highlights : "밑줄"
  memberships |o--o{ highlights : "작성자(나가면 NULL)"
  memberships ||--|| reading_progress : "진행 위치"
  users {
    uuid id PK
    text email UK
    text password_hash
    text note_font
  }
  auth_sessions {
    text id PK "sha256(토큰)"
    uuid user_id FK
    timestamptz expires_at
  }
  books {
    uuid id PK
    text title
    text file_path
    text cover_path
    int spine_count
  }
  groups {
    uuid id PK
    char invite_code UK
    text name
    uuid book_id FK
    uuid host_id FK
    enum status
    int version
  }
  memberships {
    uuid id PK
    uuid group_id FK
    uuid user_id FK
    text nickname
    text color
    enum role
  }
  highlights {
    uuid id PK
    uuid group_id FK
    uuid membership_id FK "NULL 허용"
    text cfi_range
    text selected_text
    text note
  }
  reading_progress {
    uuid membership_id PK
    text furthest_cfi
    numeric percentage
  }
```

유일 제약: `(group_id, user_id)`, `(group_id, color)`, `(group_id, nickname)`. 색은 6색 팔레트 CHECK.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> RECRUITING: 모임 만들기
  RECRUITING --> READING: 읽기 시작(방장)
  READING --> FINISHED: 완독 처리(방장)
  RECRUITING --> [*]: 삭제(방장, 메모 0개)
  FINISHED --> [*]
```

## API

오류 본문은 `{"error":{"code","message"}}`. 비로그인 401, 비멤버 404, 권한 없음 403, 상태·업무 규칙 409, 입력 오류 400, 크기 413, 횟수 초과 429.

| 메서드 | 경로 | 권한 | 주요 오류 |
|---|---|---|---|
| POST | `/api/auth/signup` | 누구나 | 400 형식, 409 `EMAIL_TAKEN`, 429 |
| POST | `/api/auth/login` | 누구나 | 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED` |
| POST | `/api/auth/logout` | 로그인 | |
| GET·PATCH | `/api/auth/me` | 본인 | 401, 400 `NOTE_FONT_INVALID` |
| GET | `/api/groups` | 로그인 | 401 |
| POST | `/api/groups` (multipart) | 로그인 | 400 `EPUB_INVALID`, 413 `EPUB_TOO_LARGE` |
| GET | `/api/groups/by-code/:code` | 로그인 | 404 |
| GET | `/api/groups/:code` | 멤버 | 404 |
| PATCH | `/api/groups/:code` (이름) | 방장 | 403 `NOT_HOST`, 409 `GROUP_FINISHED`·`VERSION_CONFLICT` |
| DELETE | `/api/groups/:code` | 방장 | 403, 409 `GROUP_STARTED`·`HAS_HIGHLIGHTS` |
| POST | `/api/groups/:code/status` | 방장 | 403, 409 `INVALID_TRANSITION`·`VERSION_CONFLICT` |
| POST | `/api/groups/:code/members` | 로그인 | 404, 409 `GROUP_FULL`·`ALREADY_MEMBER`·`COLOR_TAKEN`·`NICKNAME_TAKEN`·`GROUP_FINISHED` |
| PATCH | `/api/groups/:code/members/me` | 본인 | 404, 409 `COLOR_TAKEN`·`GROUP_FINISHED` |
| DELETE | `/api/groups/:code/members/me` | 방장 외 멤버 | 403 `HOST_CANNOT_LEAVE`, 409 `GROUP_FINISHED` |
| GET | `/api/groups/:code/book`, `/cover` | 멤버 | 404 |
| PUT | `/api/groups/:code/progress` | 멤버 | 400 `CFI_INVALID`·`CFI_OUT_OF_BOOK` (뒤로 가면 200 `advanced:false`) |
| GET | `/api/groups/:code/highlights` | 멤버 | 404 (남의 것은 내 진행 위치 이하만) |
| POST | `/api/groups/:code/highlights` | 멤버 | 409 `GROUP_NOT_READING`·`BEYOND_PROGRESS`, 400 |
| PATCH·DELETE | `/api/groups/:code/highlights/:id` | 작성자 | 404, 403 `NOT_AUTHOR`·`ANONYMOUS_HIGHLIGHT`, 409 `GROUP_FINISHED` |
| GET | `/api/health` | 누구나 | 503(DB 연결 안 됨) |

## 실행 조건

| 항목 | 조건 |
|---|---|
| Docker | Docker Engine(또는 Docker Desktop)과 Compose v2 이상(`docker compose` 명령, `up --wait` 지원). 확인한 버전: Mac Docker 29.9 + Compose 5.7, 서버 Ubuntu 24.04 + Docker 29.10 |
| 아키텍처 | linux/amd64, linux/arm64 모두 빌드된다(Apple Silicon 확인) |
| 비어 있어야 하는 포트 | **3000**(웹, `WEB_PORT`로 변경), **5432**(DB, `127.0.0.1`에만 열림, `DB_PORT`로 변경). 통합 테스트를 돌릴 때만 **54329**(테스트 DB) |
| 디스크·메모리 | 이미지 빌드에 여유 디스크 수 GB, 빌드 컨테이너 메모리 768MB 이상(512MB에서는 실패, 실측은 [docs/deploy.md](docs/deploy.md) 9절) |
| 호스트 개발(`npm run dev`, 테스트) | **Node 22**(`.nvmrc`, `package.json` `engines`가 `>=22 <23`), npm. E2E는 Playwright Chromium |

## 실행

```sh
docker compose up
```

http://localhost:3000. `.env`가 없어도 된다. DB 비밀번호와 세션 서명 키는 처음 뜰 때 `secrets` 서비스가 무작위로 만들어
볼륨에 두고(저장소에 비밀값 없음), app이 시작할 때 DB 마이그레이션(`drizzle/`)을 적용한다.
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
| `SEED_HOST_EMAIL`, `SEED_HOST_PASSWORD` | `npm run seed`에만 필수 | 없음 | 예시 데이터의 방장 테스트 계정. 비밀번호 8자 이상 |
| `SEED_MEMBER_EMAIL`, `SEED_MEMBER_PASSWORD` | `npm run seed`에만 필수 | 없음 | 예시 데이터의 멤버 테스트 계정. 비밀번호 8자 이상 |

배포 서버(`compose.prod.yaml`)는 위 키 대신 `APP_PORT`(기본 80)·`APP_IMAGE_TAG`·`SEED_*`를 서버의 `.env`에 둔다([docs/deploy.md](docs/deploy.md) 3절).

## DB 초기화

**자동 마이그레이션.** 스키마는 `drizzle/`의 SQL 마이그레이션 파일이다. app이 시작할 때(`instrumentation.ts`) 아직 적용하지 않은
마이그레이션을 적용하고, 실패하면 프로세스가 끝난다(로그에 "마이그레이션 실패"). 따로 명령을 실행할 필요가 없다.

**예시 데이터 넣기.**

```sh
docker compose run --rm app npm run seed           # compose로 띄운 앱에
npm run seed                                       # 호스트에서 npm run dev로 띄운 앱에
```

`.env`의 `SEED_HOST_EMAIL`·`SEED_HOST_PASSWORD`·`SEED_MEMBER_EMAIL`·`SEED_MEMBER_PASSWORD`로 방장·멤버 계정을 만들고,
읽는 중인 「봄·봄」 모임 하나를 만든다. 방장은 구간 1까지, 멤버는 구간 3까지 읽었고 각자 그 구간에 메모가 하나씩 있다.
**방장으로 로그인하면 멤버의 구간 3 메모가 보이지 않고, 목차에서 구간 3으로 가면 나타난다.**
여러 번 실행해도 중복으로 생기지 않는다(`setup-env.sh`가 만든 `.env`에는 예시 계정 값이 들어 있다).

**처음 상태로 되돌리기(DB·업로드·비밀값 전부).**

```sh
docker compose down -v                              # 컨테이너와 볼륨(pgdata, uploads, secrets)을 지운다
docker compose up -d --wait                         # 빈 DB로 다시 뜨고 마이그레이션을 적용한다
docker compose run --rm app npm run seed            # 예시 데이터
```

`down -v`는 가입한 계정·모임·메모와 DB 비밀번호·세션 키를 모두 지운다(로그인했던 세션도 끊긴다). 배포 서버에서는 쓰지 않는다.

**예시 모임만 되돌리기.**

```sh
docker compose run --rm app npm run seed -- --reset
```

예시 모임(멤버십·진행 위치·밑줄·책 파일 포함)을 지우고 처음 상태로 다시 만든다. 계정과 다른 모임은 그대로다.
진행 위치는 앞으로만 가서, 시연이나 확인으로 읽은 위치를 되돌리려면 이렇게 다시 만들어야 한다.

## 기능 확인 순서

방장·멤버 테스트 계정은 **LMS에 기재**. 배포 주소 http://s.jedutools.io:24025 (로컬은 http://localhost:3000 + `npm run seed`).
두 계정을 동시에 쓰려면 브라우저 창 하나는 일반, 하나는 시크릿 창으로 연다.

| 단계 | 계정 | 할 일 | 확인할 것 |
|---|---|---|---|
| 1 | 방장 | 로그인 → 서재의 「봄·봄 함께 읽기 (예시)」 | 상태 "읽는 중", 2명 |
| 2 | 방장 | 모임에 들어가 구간 1을 본다 | 내 구간 1 메모만 보인다. **멤버의 구간 3 메모는 보이지 않는다**(스포일러 차단, 서버 응답에도 없음) |
| 3 | 방장 | 목차 → 구간 3 | 멤버의 밑줄과 메모가 나타난다(스포일러 해제). 다시 구간 1로 돌아가도 진행 위치는 앞으로만 가서 계속 보인다 |
| 4 | 방장 | 구간 3에서 문장을 끌어(휴대폰은 길게 눌러) 고르고 "메모 남기기" → 저장 → 새로고침 | 내 색 밑줄과 메모가 남아 있다. 내 메모는 "고치기·지우기"가 된다 |
| 5 | 방장 | 멤버의 밑줄을 누른다 | **남의 메모에는 고치기·지우기 버튼이 없다.** API로 직접 고치려 해도 서버가 403 `NOT_AUTHOR`로 거절한다 |
| 6 | 멤버 | 다른 창에서 로그인 → 같은 모임 | 방장의 구간 1 메모와 내 구간 3 메모가 보인다. 방장이 4단계에서 쓴 메모는 내가 그 위치까지 읽었을 때만 보인다 |
| 7 | 멤버 | 모임 패널의 초대 링크(`/join/{코드}`)를 다시 연다 | 참가 화면이 아니라 모임으로 바로 간다(**중복 참가 없음**, API로 다시 보내면 409 "이미 참가한 모임이에요."). 정원이 찬 모임은 참가 화면에 "모임 인원이 가득 찼어요(6/6)." |
| 8 | 방장 | 모임 패널 → "완독 처리" → 확인 → 문장을 고른다 | **"완독한 모임에는 메모를 남길 수 없어요."** 메모 버튼 대신 이유가 나오고, 서버도 409 `GROUP_FINISHED`로 거절한다 |

8단계는 되돌릴 수 없다. 예시 모임이 완독 상태가 되면 이후 확인하는 사람은 메모를 쓸 수 없으므로, 서버에서 `seed -- --reset`으로
처음 상태로 되돌린다([docs/deploy.md](docs/deploy.md) 6절).

## 테스트

```sh
npm run typecheck && npm run lint
npm test                                        # 단위 91개: CFI 비교, 상태 전이 표, 색 배정, EPUB 검사, 횟수 제한 등
npm run db:test:up && npm run test:int          # 통합 109개: 실제 PostgreSQL(tmpfs)에 붙는 API·트랜잭션·동시성 테스트
docker compose up -d --wait && npm run test:e2e # E2E: Playwright(390px·데스크톱·iPhone 터치)
```

E2E 브라우저는 처음 한 번 `npx playwright install chromium`.

## 개발

```sh
nvm use && npm ci
sh scripts/setup-env.sh          # 호스트 개발에는 .env가 필요하다(compose를 처음 띄우기 전에)
docker compose up -d --wait db
npm run dev
```

## 시연용 전자책 출처

시연과 예시 데이터에 쓰는 `seed/bombom.epub`은 김유정 「봄·봄」으로 만든다.

| 항목 | 내용 |
|---|---|
| 작품 | 김유정, 「봄·봄」. 최초 발표 『조광』 1935년 12월호 |
| 저작권 | 퍼블릭 도메인(작가 1937년 사망, 사후 70년 경과) |
| 본문 출처 | 한국어 위키문헌 「봄봄」 [리비전 458652](https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652) (2026-08-26) |
| 판본 | 위키문헌 판은 **저본(옮긴 판본)을 밝히지 않았고**, 표기는 대부분 **현대 맞춤법**이다. 1935년 발표 당시의 표기와 다르다 |
| 라이선스 | 위키문헌 본문은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)(저작자: 위키문헌 기여자). 이 EPUB도 같은 조건으로 배포한다 |
| 바꾼 것 | **원작에는 장 구분이 없다.** 스포일러 방지 시연을 위해 문단 경계에서 글자 수가 비슷한 5개 구간으로 나누고(문장이 문단을 넘어 이어지는 곳은 피함) "구간 1~5" 제목을 붙였다. 문단 안의 줄바꿈은 공백으로 바꾸고 위키 틀·분류를 뺐다. 본문 문장은 고치지 않았다 |

다시 만들기: `python3 scripts/make_sample_epub.py` (원문 스냅샷 `seed/source/bombom.wikitext`에서 생성하며, 같은 입력이면 같은 바이트의 EPUB이 나온다).
EPUB 안의 마지막 "출처" 페이지에도 같은 내용이 들어 있다.

## 제한사항

자세한 내용은 보고서(제출 시 추가)의 "한계와 개선점".

- EPUB만 지원한다. 예전 PDF 읽기 코드(`components/PdfReader.tsx`, `lib/pdfjs.ts`)는 남아 있지만 화면에서 쓰지 않는다.
- 진행 위치는 사용자가 보고하는 값이다. 조작해도 스포일러를 당하는 것은 본인뿐이며, 남의 안 읽은 메모를 API로 볼 방법은 없다.
- 실시간 반영은 15초 주기 조회다(창에 돌아오거나 내가 더 읽으면 바로 다시 받는다).
- 배포는 HTTP라 쿠키가 네트워크 구간에서 평문으로 오간다(HTTPS를 붙이면 `COOKIE_SECURE=true`).
