## Term Project

### 읽은 만큼만 보이는 함께 읽기 서비스 「행간」 구현
#### 과제 보고서: [보고서 PDF 보기](docs/report.pdf)
#### 시연 영상: [시연 영상 보기](https://drive.google.com/file/d/1-UdsyyjSO1HFFdtIaESMFRhcKkSdz8O7/view?usp=drive_link)

### 1. 프로젝트와 실행 방법

행간은 2~6명의 소모임이 같은 전자책(EPUB)을 함께 읽으며 문장에 밑줄과 메모를 남기는 웹 서비스입니다. 방장이 EPUB을 올려 모임을 만들고 초대 링크로 멤버를 부릅니다. 각 멤버가 읽은 가장 먼 위치를 서버에 저장하고, 남의 메모는 그 밑줄의 끝 위치가 내가 읽은 위치 이하일 때만 응답에 넣습니다. 안 읽은 부분의 메모는 브라우저로 내려가지 않으므로 개발자 도구로도 볼 수 없습니다. 모임 상태(모집 중 → 읽는 중 → 완독), 참가 정원, 나가기와 익명화는 PostgreSQL 트랜잭션으로 처리합니다.

- 배포 주소: <http://s.jedutools.io:24025>
- 테스트 계정(방장·멤버): LMS에 기재

사용 기술은 Next.js 14(App Router, 화면과 API), React 18, Tailwind CSS 3, epub.js, PostgreSQL 17, Drizzle ORM, Docker Compose, Vitest, Playwright입니다.

실행에는 **Docker Desktop**(Compose v2)만 필요합니다. `.env`를 만들지 않아도 됩니다. 호스트의 **3000**(웹)과 **5432**(DB, `127.0.0.1`에만 열림) 포트가 비어 있어야 합니다. 다른 포트를 쓰려면 `WEB_PORT=3001 DB_PORT=5433 docker compose up -d`처럼 지정합니다.

```bash
git clone https://github.com/zohijin-k/haenggan.git
cd haenggan
docker compose up -d
docker compose run --rm app npm run seed
```

app이 시작할 때 `drizzle/`의 마이그레이션을 자동으로 적용합니다. 시드는 방장·멤버 계정과 읽는 중인 예시 모임 「봄·봄 함께 읽기 (예시)」를 만들고, 마지막에 계정을 출력합니다. `.env`에 `SEED_*` 값이 없으면 아래 이메일과 무작위 비밀번호로 만들며, 비밀번호는 이 출력에만 나옵니다. 출력된 계정으로 <http://localhost:3000>에 로그인합니다.

| 계정 | 역할 | 예시 모임에서의 상태 |
| :--- | :--- | :--- |
| `host@haenggan.test` | 방장(닉네임 점순) | 구간 1까지 읽음, 구간 1에 메모 1개 |
| `member@haenggan.test` | 멤버(닉네임 덕돌) | 구간 3까지 읽음, 구간 3에 메모 1개 |

**채점 시 참고**

- 처음 `docker compose up -d`는 이미지를 빌드하므로 몇 분 걸립니다. 두 번째부터는 바로 뜹니다.
- 방장과 멤버를 동시에 보려면 방장은 브라우저 일반 창, 멤버는 시크릿 창에서 로그인합니다(로그인 쿠키가 창마다 따로 저장됩니다).
- 새 모임을 만들 때는 저장소의 `seed/bombom.epub`을 올리면 됩니다.
- 예시 모임을 완독 처리했거나 멤버가 나간 뒤 처음 상태로 다시 보려면 `docker compose run --rm app npm run seed -- --reset`을 실행합니다.

시드는 여러 번 실행해도 계정과 모임을 중복으로 만들지 않습니다. 이미 있는 계정의 비밀번호는 `SEED_*_PASSWORD`를 지정했을 때만 바꿉니다.

DB를 처음 상태로 되돌리려면 아래 명령을 실행합니다. 가입한 계정·모임·메모와 DB 비밀번호·세션 키가 모두 삭제되고, 시드를 다시 돌리면 새 비밀번호가 출력됩니다. 시드 비밀번호를 잊었을 때도 이렇게 합니다.

```bash
docker compose down -v
docker compose up -d
docker compose run --rm app npm run seed
```

계정과 다른 모임은 두고 예시 모임(멤버십·진행 위치·밑줄·책 파일)만 처음 상태로 되돌리려면 아래 명령을 실행합니다. 진행 위치는 앞으로만 가므로 읽은 위치를 되돌릴 때도 사용합니다.

```bash
docker compose run --rm app npm run seed -- --reset
```

처음 실행할 때 `secrets` 서비스가 DB 비밀번호와 세션 서명 키를 무작위로 만들어 `secrets` 볼륨에 둡니다. DB 데이터는 `pgdata`, 업로드한 EPUB과 표지는 `uploads` 볼륨에 저장합니다. 저장소에는 비밀값이 없습니다. `.env`, `node_modules`, `.next`, 로컬 업로드 폴더(`data/`), 테스트 결과물은 `.gitignore`로 제외하고 `package-lock.json`은 포함합니다.

#### 1-1. 환경변수

키와 설명은 [.env.example](.env.example)에 있습니다. 모두 선택이며, 값을 바꿀 때만 `sh scripts/setup-env.sh`(Windows: `powershell -ExecutionPolicy Bypass -File scripts/setup-env.ps1`)로 `.env`를 만듭니다.

| 키 | 기본값 | 설명 |
| :--- | :--- | :--- |
| `POSTGRES_USER` / `POSTGRES_DB` | `haenggan` / `haenggan` | PostgreSQL 계정·DB 이름 |
| `POSTGRES_PASSWORD` | 비우면 무작위 생성 | DB 비밀번호. 호스트에서 `npm run dev`로 개발할 때만 채웁니다 |
| `DATABASE_URL` | 없음 | 호스트 개발용 DB 주소. compose 안의 app은 secrets 볼륨에서 주소를 만듭니다 |
| `SESSION_SECRET` | 비우면 무작위 생성 | 세션 쿠키 서명 키(32자 이상) |
| `COOKIE_SECURE` | `false` | HTTPS로 서비스할 때만 `true`. HTTP에서 `true`면 로그인이 되지 않습니다 |
| `TRUST_PROXY` | `false` | 리버스 프록시 뒤일 때만 `true`(`X-Forwarded-For`를 로그인 횟수 제한에 사용) |
| `WEB_PORT` / `DB_PORT` | `3000` / `5432` | 호스트에 여는 웹·DB 포트 |
| `UPLOAD_DIR` | `./data/uploads` | 호스트 개발 때 업로드 파일 위치. compose 안에서는 `/data/uploads` 볼륨 |
| `SEED_HOST_EMAIL`, `SEED_HOST_PASSWORD` | `host@haenggan.test`, 무작위 | 시드 방장 계정. 비밀번호 8자 이상 |
| `SEED_MEMBER_EMAIL`, `SEED_MEMBER_PASSWORD` | `member@haenggan.test`, 무작위 | 시드 멤버 계정. 비밀번호 8자 이상 |

#### 1-2. 과제 요구사항별 구현 내용

| 요구사항 | 코드에 반영한 내용 | 검증 결과 |
| :--- | :--- | :--- |
| 회원가입·로그인 | 이메일·비밀번호 가입, bcrypt 해시 저장, DB 세션과 서명된 httpOnly 쿠키(30일), 로그아웃 시 세션 행 삭제, 15분에 10회 횟수 제한 | 통합 `auth.test.ts`, `rateLimit.test.ts`, E2E `auth.spec.ts` 통과 |
| 접근 권한 | 모든 API가 로그인(401) → 멤버십(404) → 역할·작성자(403) → 상태(409) → 입력(400) 순서로 검사합니다. 비멤버에게는 403 대신 404를 줍니다 | 비멤버 404, 남의 메모 403(방장이어도), 멤버의 완독 처리 403 테스트 통과 |
| 상태 전이 | `lib/rules.ts`의 `TRANSITIONS` 표(모집 중 → 읽는 중 → 완독)에 있는 전환만 허용하고, `version` 조건부 UPDATE로 한 번만 바꿉니다 | 허용·거절 전환, 오래된 version 409, 완독 동시 요청 테스트 통과 |
| 삭제할 수 없는 데이터 | 읽기를 시작했거나 메모가 있는 모임은 삭제를 막고 완독 처리를 안내합니다. 나간 멤버의 메모는 누구도 고치거나 지울 수 없고, 완독한 모임의 메모도 수정·삭제할 수 없습니다 | 모임 삭제 409, 익명 메모 403, 완독 후 수정·삭제 409 테스트 통과 |
| 정원·중복 참가 | 모임 행을 `FOR UPDATE`로 잠근 뒤 인원·중복을 다시 셉니다. `(모임, 사용자)`, `(모임, 색)`, `(모임, 닉네임)` 유일 제약을 마지막 방어선으로 둡니다 | 7번째 참가 409, 동시 8명 참가 시 5명만 성공·색 중복 없음 테스트 통과 |
| 스포일러 규칙 | 진행 위치는 앞으로만 저장하고, 남의 메모는 밑줄 끝 위치 ≤ 내 진행 위치일 때만 서버가 응답에 넣습니다. 비교할 수 없으면 숨깁니다 | 구간 1에서 0개 → 구간 3 도달 후 1개, 익명 메모도 같은 규칙 테스트, E2E 통과 |
| 일관성(트랜잭션) | 모임 만들기, 참가, 나가기, 진행 위치 저장, 메모 쓰기를 각각 한 트랜잭션으로 처리합니다. 실패 지점을 주입해 롤백을 확인합니다 | 파일 저장 뒤 DB 실패 시 롤백·파일 삭제, 나가기 중간 실패 시 원상태 테스트 통과 |
| 입력 검증 | 이메일 형식, 비밀번호 8자 이상·72바이트 이하, 닉네임 12자, 모임 이름 40자, 메모 1000자, CFI 형식과 책 범위, EPUB 구조와 30MB, JSON 64KB를 서버에서 검사합니다 | 잘못된 입력 400·413 테스트, EPUB 검사 단위 테스트 통과 |

설계, 상태 전이, 트랜잭션은 [과제 보고서](docs/report.pdf)에 정리했습니다.

### 2. 테스트 및 화면 검증

#### 2-1. 테스트 실행

```bash
nvm use && npm ci                                   # Node 22
npm run typecheck && npm run lint
npm test                                            # 단위
npm run db:test:up && npm run test:int              # 통합: 테스트 DB 127.0.0.1:54329(tmpfs)
docker compose up -d --wait && npm run test:e2e     # E2E: 처음 한 번 npx playwright install chromium
```

E2E는 기본으로 <http://127.0.0.1:3000>을 대상으로 하며 `E2E_BASE_URL`로 다른 주소를 지정할 수 있습니다. 시드 계정 테스트(`seed.spec.ts`)는 `.env`나 환경변수에 `SEED_*` 값이 있을 때만 실행됩니다.

#### 2-2. 테스트 결과

Node.js v22.23.5, Docker 29.9.3(Compose 5.7.0, Apple Silicon)에서 커밋 `7519c02` 코드로 다시 실행했습니다.

| 실행 항목 | 결과 | 확인 내용 |
| :--- | :--- | :--- |
| `npm run typecheck`, `npm run lint` | 오류 0 | TypeScript 타입, ESLint 경고 0 |
| `npm test` | PASS 91 / 91 (8 파일) | CFI 비교와 epub.js 대조, 상태 전이 표, 색 배정, EPUB 검사, 세션 토큰, 횟수 제한 |
| `npm run test:int` | PASS 111 / 111 (7 파일) | 실제 PostgreSQL에서 인증, 권한, 상태 전이, 정원, 동시 요청, 롤백, 스포일러 경계, 시드, 마이그레이션 |
| `npm run test:e2e` | PASS 19, SKIP 2 / 21 | 휴대폰 폭·데스크톱 두 계정 흐름, 시드 계정, 보안 헤더, 느린 화면 로딩, 터치 선택. SKIP 2는 터치 테스트가 터치 기기 프로젝트(iphone)에서만 실행되기 때문입니다 |

#### 2-3. 화면 검증

1장의 순서대로 실행하고 시드를 돌린 상태에서 위에서부터 따라 하면 됩니다. 방장은 일반 창, 멤버는 시크릿 창입니다. U03~U05는 예시 모임을 바꾸므로, 다시 보려면 `docker compose run --rm app npm run seed -- --reset`을 실행합니다. 같은 흐름을 E2E `tests/e2e/core.spec.ts`(새 계정 두 개로 U01~U05)와 `tests/e2e/seed.spec.ts`(시드 계정으로 U03)가 자동으로 확인합니다.

| ID | 계정·창 | 따라 할 순서 | 보여야 하는 것 | 결과 |
| :--- | :--- | :--- | :--- | :--- |
| U01 | 방장 · 일반 창 | <http://localhost:3000> → `host@haenggan.test`와 시드 출력 비밀번호로 **로그인** → 내 서재에서 **새 모임 만들기** → **파일 고르기**로 `seed/bombom.epub` 선택 → 닉네임 입력, 색 선택 → **모임 만들기** | 새 모임의 책 화면이 열리고 상단에 "모집 중". 오른쪽 위 **모임** → **초대 링크 복사**로 링크를 복사 | PASS |
| U02 | 멤버 · 시크릿 창 | U01에서 복사한 초대 링크를 주소창에 붙여넣기 → 로그인 화면에서 `member@haenggan.test`로 **로그인**(새 계정은 **회원가입**) → 닉네임 입력 → **참가하기** | 로그인 뒤 참가 화면으로 돌아오고, 방장이 쓰는 색은 ✕ 표시로 고를 수 없음. 참가 뒤 책 화면이 열림. 방장이 **모임** → **읽기 시작**을 누르면 "읽는 중"으로 바뀜 | PASS |
| U03 | 방장 · 일반 창 | 왼쪽 위 **←**로 내 서재 → 「봄·봄 함께 읽기 (예시)」 → 구간 1 확인 → 오른쪽 위 **목차** → **구간 3** | 구간 1에는 방장 자신의 밑줄만 있고 멤버(덕돌)의 메모가 없음. 구간 3으로 가면 첫 문장에 덕돌의 밑줄이 나타나고, 누르면 메모가 덕돌의 글씨체로 보임 | PASS |
| U04 | 멤버 · 시크릿 창 → 방장 · 일반 창 | 멤버: 왼쪽 위 **←**로 내 서재 → 「봄·봄 함께 읽기 (예시)」 → **모임** → **모임 나가기** → 확인 창에서 **나가기**. 방장: 같은 모임 화면을 새로고침 → 구간 3의 밑줄 누르기 | 확인 창에 "내 밑줄과 메모 1개는 이름 없이 회색으로 남고"가 보임. 방장 화면에서는 밑줄이 회색이고 이름 자리에 "나간 멤버", 기본 글씨체, 고치기 버튼 없음 | PASS |
| U05 | 방장 · 일반 창 | 같은 모임에서 **모임** → **완독 처리** → 확인 창에서 **완독 처리** → 본문 문장을 드래그해 선택 | 상단 상태가 "완독", 모임 패널에 "완독한 모임이에요. 메모는 읽기만 할 수 있어요.", 문장을 고르면 **메모 남기기** 대신 "완독한 모임에는 메모를 남길 수 없어요."가 보임 | PASS |
| U06 | 방장 · 일반 창(배포 서버) | <http://s.jedutools.io:24025> → LMS의 방장 계정으로 로그인 → 「봄·봄 함께 읽기 (예시)」 → 구간 1 | 로컬 U03과 같게 구간 1에 멤버의 구간 3 메모가 없음. 서버 재부팅 뒤에도 로그인과 메모가 그대로 유지됨 | PASS(2026-12-01 배포·재부팅 확인, 2026-12-02 `/api/health` 200 재확인) |

#### 2-4. 화면 캡처

휴대폰에 가까운 720×900 화면에서 캡처했습니다. 이미지를 누르면 원본 크기로 볼 수 있습니다.

**U01 · 모임 만들기: EPUB, 모임 이름, 닉네임, 6색**

![U01 모임 만들기 화면](docs/screenshots/U01-create-group.png)

**U02 · 초대 링크로 참가: 이미 쓰는 색은 고를 수 없음**

![U02 초대 링크 참가 화면](docs/screenshots/U02-join-invite-link.png)

**U03 · 스포일러 규칙: 구간 1까지 읽은 방장에게는 멤버의 구간 3 메모가 없음**

![U03 구간 1에서 멤버 메모가 보이지 않는 화면](docs/screenshots/U03-spoiler-section1-hidden.png)

**U03 · 스포일러 규칙: 구간 3에 도달하면 멤버의 밑줄과 메모가 작성자 글씨체로 보임**

![U03 구간 3에서 멤버 메모가 나타난 화면](docs/screenshots/U03-spoiler-section3-revealed.png)

**U04 · 멤버가 나간 뒤: 이름 대신 "나간 멤버", 회색 밑줄, 기본 글씨체**

![U04 나간 멤버의 익명 메모](docs/screenshots/U04-left-member-anonymous.png)

**U05 · 완독 뒤: 새 메모는 이유와 함께 막힘**

![U05 완독한 모임의 읽기 전용 화면](docs/screenshots/U05-finished-read-only.png)

### 3. 검증 범위와 AI 활용

- 검증은 macOS(Apple Silicon), Docker 29.9.3·Compose 5.7.0, Node.js v22.23.5에서 수행했습니다. 통합 테스트는 메모리(tmpfs)에만 데이터를 두는 테스트 DB를 사용했고, E2E는 별도 compose 프로젝트로 띄운 스택에서 실행했습니다.
- **JCloud 배포:** 서버(Ubuntu 24.04, 메모리 2GB, 디스크 여유 약 4GB)에서는 빌드하지 않습니다. Mac에서 `docker buildx`로 linux/amd64 이미지를 만들고 `docker save | gzip`으로 옮겨 서버에서 `docker load` 후 `compose.prod.yaml`로 띄웁니다. 서버의 80번 포트가 밖의 `s.jedutools.io:24025`로 연결됩니다. 절차와 배포 기록은 [docs/deploy.md](docs/deploy.md)에 있습니다.
- **AI 활용:** Anthropic의 Claude Code를 코딩 도구로 사용했습니다. `server/services`의 인증·모임·참가·나가기·읽기 로직과 트랜잭션 처리, `lib/cfi.ts`의 위치 비교, 화면 컴포넌트, 단위·통합·E2E 테스트, Docker 구성과 배포 스크립트를 Claude Code로 구현했습니다. README·보고서 초안과 ERD·상태 전이 그림 작성에도 AI를 활용했습니다. 서비스 기획과 업무 규칙(스포일러 기준, 나가기 정책, 정원, 계정 글씨체)은 직접 결정했고, 단계마다 결과를 실행하고 화면을 직접 확인한 뒤 고칠 점을 다시 지시했습니다.
- **예시 책 출처:** `seed/bombom.epub`은 김유정 「봄·봄」(1935, 퍼블릭 도메인)의 한국어 위키문헌 본문([리비전 458652](https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652))으로 만들었습니다. 위키문헌 본문은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)(저작자: 위키문헌 기여자)이며 이 EPUB도 같은 조건으로 배포합니다. 원작에는 장 구분이 없어 문단 경계에서 5개 구간으로 나누고 "구간 1~5" 제목을 붙였으며, 본문 문장은 고치지 않았습니다.
