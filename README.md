## Term Project

### 읽은 만큼만 보이는 함께 읽기 서비스 「행간」 구현
#### 과제 보고서: [보고서 PDF 보기](docs/report.pdf)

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

### 2. 과제 요구사항

아래 표는 구현 범위와 검증 증거를 요약합니다. 설계 근거와 대표 시나리오는 [과제 보고서](docs/report.pdf)와 [설계 문서](docs/design.md)에 있습니다.

| 평가 항목 | 구현·확인할 내용 | 검증 요약 |
| :--- | :--- | :--- |
| **인증·권한** | 세션 기반 로그인, 401·404·403·409·400 검사 순서, 비멤버 404 | 쿠키 위조·만료·로그아웃 후 재사용, 비멤버·남의 메모 접근 테스트 통과 |
| **상태 전이** | 방장만, 표에 있는 전환만, 내가 본 version일 때만 변경 | 멤버 403, 잘못된 전환 409, 오래된 version 409, 동시 완독 처리 한 번만 반영 |
| **참가·정원** | 6명 정원, 중복 참가 금지, 색·닉네임 중복 금지 | 정원 초과·중복 참가·동시 참가·같은 색 동시 선택 테스트 통과 |
| **스포일러 규칙** | 진행 위치 앞으로만, 서버 측 메모 필터, 읽지 않은 위치에 메모 금지 | 경계 조건·익명 메모·잘못된 CFI 테스트 통과, epub.js와 비교 결과 대조 |
| **나가기·익명화** | 멤버십과 진행 위치 삭제, 메모는 작성자 없이 남김 | 익명 응답에 작성자 정보 없음, 수정·삭제 403, 중간 실패 롤백 |
| **화면·배포** | 두 계정 브라우저 흐름, JCloud 배포, 재시작 후 데이터 유지 | E2E와 U01~U06 화면 검증 |

#### 2-1. 회원가입·로그인

##### 구현 설명

- `POST /api/auth/signup`은 이메일을 trim·소문자로 정리하고 비밀번호 길이를 검사한 뒤 bcrypt 해시만 저장합니다. 계정과 첫 세션을 한 트랜잭션에서 만들고 201을 반환합니다. 이미 가입한 이메일은 409 `EMAIL_TAKEN`입니다. 구현은 `server/services/auth.ts`의 `signup()`과 `app/api/auth/signup/route.ts`입니다.
- `POST /api/auth/login`은 틀린 비밀번호와 없는 이메일 모두 같은 401 `INVALID_CREDENTIALS`를 반환합니다. 없는 이메일도 `burnPasswordCheck()`로 해시 비교 시간을 써서 응답 시간으로 가입 여부를 알기 어렵게 했습니다.
- 세션은 무작위 토큰의 sha256만 `auth_sessions`에 저장하고, 쿠키 `hg_session`에는 서명한 토큰을 `HttpOnly; SameSite=Lax`로 30일 동안 둡니다. `POST /api/auth/logout`은 서버의 세션 행을 지웁니다. 구현은 `server/auth/session.ts`의 `createSession()`, `requireUser()`, `destroySession()`입니다.
- 로그인·회원가입은 `server/rateLimit.ts`의 `limitAuthAttempt()`가 15분에 10회로 제한하고, 넘으면 429 `RATE_LIMITED`와 `Retry-After`를 반환합니다.
- 페이지는 `middleware.ts`가 쿠키 서명을 확인해 로그인 화면으로 보내고, 원래 주소를 `?next=`로 들고 가 로그인 뒤 돌아옵니다. 초대 링크 `/join/{코드}`도 가입 뒤 참가 화면으로 돌아옵니다.

#### 2-2. 모임 상태 전이

##### 구현 설명

상태 변경은 `POST /api/groups/:code/status` 본문 `{"to":"READING","version":0}` 형식입니다. `server/services/groups.ts`의 `changeStatus()`가 방장인지 확인하고, `lib/rules.ts`의 `transitionError()`로 허용된 전환인지 판단합니다.

| 행동 | 주체 | 조건 | 거절 |
| :--- | :--- | :--- | :--- |
| 읽기 시작 | 방장 | 모집 중(`RECRUITING`) | 멤버 403 `NOT_HOST`, 다른 상태 409 `INVALID_TRANSITION` |
| 완독 처리 | 방장 | 읽는 중(`READING`) | 모집 중에서 바로 완독 409 `INVALID_TRANSITION` |
| 되돌리기 | 없음 | 완독은 종료 상태, 모집 중으로 되돌릴 수 없음 | 409 `INVALID_TRANSITION` |
| 동시·오래된 요청 | 방장 | 요청의 `version`이 현재 값과 같아야 함 | 409 `VERSION_CONFLICT`, `version` 없음 400 `VERSION_REQUIRED` |
| 모임 삭제 | 방장 | 모집 중이고 메모 0개 | 409 `GROUP_STARTED`, 409 `HAS_HIGHLIGHTS`(완독 처리로 마무리하라고 안내) |

- 변경은 `UPDATE groups SET status = :to, version = version + 1 WHERE id = :id AND status = :from AND version = :v`로 합니다. 바뀐 행이 0개면 다른 요청이 먼저 바꾼 것이므로 409를 반환합니다.
- 완독한 모임은 읽기 전용입니다. 새 메모, 메모 수정·삭제, 참가, 나가기, 닉네임·색 변경을 모두 409로 막고 진행 위치 저장만 허용합니다. 늦게 읽는 멤버도 메모를 계속 발견할 수 있게 하기 위해서입니다.
- 모임 삭제(`DELETE /api/groups/:code`)는 `deleteGroup()`이 모임 행을 잠근 트랜잭션에서 상태와 메모 수를 확인합니다.

#### 2-3. 참가와 정원

##### 구현 설명

- `POST /api/groups/:code/members` 본문은 `{"nickname":"덕돌","color":"#..."}` 형식이며 색은 생략할 수 있습니다. 생략하면 비어 있는 첫 색을 줍니다.
- `server/services/members.ts`의 `joinGroup()`은 트랜잭션 안에서 `findGroupByCode(tx, code, "update")`로 모임 행을 `FOR UPDATE` 잠근 뒤 상태, 중복 참가, 인원, 닉네임, 색을 차례로 확인합니다. 통과하면 멤버십과 진행 위치 행을 함께 만들고 201을 반환합니다.
- 정원은 색 팔레트 수와 같은 6명(`GROUP_CAPACITY`)입니다. 거절은 409 `GROUP_FINISHED`, `ALREADY_MEMBER`, `GROUP_FULL`, `NICKNAME_TAKEN`, `COLOR_TAKEN`과 400 `NICKNAME_INVALID`, `COLOR_INVALID`입니다. 없는 코드나 형식이 틀린 코드는 404 `GROUP_NOT_FOUND`입니다.
- 잠금을 지나 유일 제약 위반(23505)이 나면 `mapUniqueViolation()`이 제약 이름에 맞는 409로 바꿉니다.

#### 2-4. 스포일러 규칙

##### 구현 설명

진행 위치 저장과 메모 목록 조회는 다음 구조로 동작합니다. 위치는 EPUB CFI 문자열이며 비교 함수는 `lib/cfi.ts`에 직접 구현해 화면과 서버가 함께 씁니다.

```text
PUT /api/groups/:code/progress   {cfi, percentage}            updateProgress()
BEGIN
  멤버인지 확인(loadMember)
  CFI 형식과 책 범위 확인(checkCfi) → 틀리면 400 CFI_INVALID / CFI_OUT_OF_BOOK
  내 reading_progress 행 SELECT ... FOR UPDATE
  새 위치가 저장된 위치보다 뒤(isAdvance) → 저장, {advanced:true}
  같거나 앞                            → 그대로 두고 200 {advanced:false}
COMMIT

GET /api/groups/:code/highlights                               listHighlights()
  멤버인지 확인 → 내 furthest_cfi 조회
  모임의 밑줄을 읽어 서버에서 거른다
    내 밑줄                           → 포함
    남의 밑줄(나간 멤버 포함)          → 밑줄 끝 ≤ 내 위치(isRevealedAt)일 때만 포함
    아직 읽은 위치가 없거나 비교 불가  → 제외
  걸러진 목록만 응답
```

- 페이지 경계에 걸친 문장이 미리 보이지 않도록 밑줄의 시작이 아니라 끝 위치로 비교합니다.
- `POST /api/groups/:code/highlights`(`createHighlight()`)는 읽는 중인 모임에서만 허용하고(409 `GROUP_NOT_READING`), 내가 아직 읽지 않은 위치에는 409 `BEYOND_PROGRESS`로 메모를 막습니다.
- 메모 수정·삭제(`PATCH`·`DELETE /api/groups/:code/highlights/:id`)는 작성자만 가능합니다. 남의 메모는 403 `NOT_AUTHOR`입니다.
- 남의 진행 위치는 모임 정보 응답(`getGroupState()`)에 퍼센트만 넣고 CFI는 넣지 않습니다.

#### 2-5. 나가기와 익명화

##### 구현 설명

- `DELETE /api/groups/:code/members/me`는 `server/services/members.ts`의 `leaveGroup()`이 한 트랜잭션에서 처리합니다. 모임 행 `FOR UPDATE` → 방장이면 403 `HOST_CANNOT_LEAVE` → 완독이면 409 `GROUP_FINISHED` → 내 메모 수 세기 → 진행 위치 삭제 → 멤버십 삭제 순서입니다.
- 밑줄은 `highlights.membership_id`의 `ON DELETE SET NULL`로 작성자가 비어 남습니다. 응답은 `author: null`이며 닉네임·색·글씨체를 넣지 않으므로 나간 사람이 여럿이어도 구분되지 않습니다. 화면에는 회색 밑줄과 "나간 멤버"로 표시합니다.
- 익명 메모는 누구도 고치거나 지울 수 없고(403 `ANONYMOUS_HIGHLIGHT`), 스포일러 규칙은 똑같이 적용됩니다.
- 다시 참가하면 새 멤버로 들어오며 예전 메모는 돌아오지 않습니다. 응답 `{anonymizedHighlights: n}`의 n은 이름 없이 남은 내 메모 수입니다.

#### 2-6. 테스트 및 화면 검증

##### 테스트 실행

```bash
nvm use && npm ci                                   # Node 22
npm run typecheck && npm run lint
npm test                                            # 단위
npm run db:test:up && npm run test:int              # 통합: 테스트 DB 127.0.0.1:54329(tmpfs)
docker compose up -d --wait && npm run test:e2e     # E2E: 처음 한 번 npx playwright install chromium
```

E2E는 기본으로 <http://127.0.0.1:3000>을 대상으로 하며 `E2E_BASE_URL`로 다른 주소를 지정할 수 있습니다. 시드 계정 테스트(`seed.spec.ts`)는 `.env`나 환경변수에 `SEED_*` 값이 있을 때만 실행됩니다.

##### 테스트 결과

Node.js v22.23.5, Docker 29.9.3(Compose 5.7.0, Apple Silicon)에서 커밋 `7519c02` 코드로 다시 실행했습니다.

| 실행 항목 | 결과 | 확인 내용 |
| :--- | :--- | :--- |
| `npm run typecheck`, `npm run lint` | 오류 0 | TypeScript 타입, ESLint 경고 0 |
| `npm test` | PASS 91 / 91 (8 파일) | CFI 비교와 epub.js 대조, 상태 전이 표, 색 배정, EPUB 검사, 세션 토큰, 횟수 제한 |
| `npm run test:int` | PASS 111 / 111 (7 파일) | 실제 PostgreSQL에서 인증, 권한, 상태 전이, 정원, 동시 요청, 롤백, 스포일러 경계, 시드, 마이그레이션 |
| `npm run test:e2e` | PASS 19, SKIP 2 / 21 | 휴대폰 폭·데스크톱 두 계정 흐름, 시드 계정, 보안 헤더, 느린 화면 로딩, 터치 선택. SKIP 2는 터치 테스트가 터치 기기 프로젝트(iphone)에서만 실행되기 때문입니다 |

##### 화면 검증

1장의 순서대로 실행하고 시드를 돌린 상태에서 위에서부터 따라 하면 됩니다. 방장은 일반 창, 멤버는 시크릿 창입니다. U03~U05는 예시 모임을 바꾸므로, 다시 보려면 `docker compose run --rm app npm run seed -- --reset`을 실행합니다. 같은 흐름을 E2E `tests/e2e/core.spec.ts`(새 계정 두 개로 U01~U05)와 `tests/e2e/seed.spec.ts`(시드 계정으로 U03)가 자동으로 확인합니다.

| ID | 계정·창 | 따라 할 순서 | 보여야 하는 것 | 결과 |
| :--- | :--- | :--- | :--- | :--- |
| U01 | 방장 · 일반 창 | <http://localhost:3000> → `host@haenggan.test`와 시드 출력 비밀번호로 **로그인** → 내 서재에서 **새 모임 만들기** → **파일 고르기**로 `seed/bombom.epub` 선택 → 닉네임 입력, 색 선택 → **모임 만들기** | 새 모임의 책 화면이 열리고 상단에 "모집 중". 오른쪽 위 **모임** → **초대 링크 복사**로 링크를 복사 | PASS |
| U02 | 멤버 · 시크릿 창 | U01에서 복사한 초대 링크를 주소창에 붙여넣기 → 로그인 화면에서 `member@haenggan.test`로 **로그인**(새 계정은 **회원가입**) → 닉네임 입력 → **참가하기** | 로그인 뒤 참가 화면으로 돌아오고, 방장이 쓰는 색은 ✕ 표시로 고를 수 없음. 참가 뒤 책 화면이 열림. 방장이 **모임** → **읽기 시작**을 누르면 "읽는 중"으로 바뀜 | PASS |
| U03 | 방장 · 일반 창 | 왼쪽 위 **←**로 내 서재 → 「봄·봄 함께 읽기 (예시)」 → 구간 1 확인 → 오른쪽 위 **목차** → **구간 3** | 구간 1에는 방장 자신의 밑줄만 있고 멤버(덕돌)의 메모가 없음. 구간 3으로 가면 첫 문장에 덕돌의 밑줄이 나타나고, 누르면 메모가 덕돌의 글씨체로 보임 | PASS |
| U04 | 멤버 · 시크릿 창 → 방장 · 일반 창 | 멤버: 왼쪽 위 **←**로 내 서재 → 「봄·봄 함께 읽기 (예시)」 → **모임** → **모임 나가기** → 확인 창에서 **나가기**. 방장: 같은 모임 화면을 새로고침 → 구간 3의 밑줄 누르기 | 확인 창에 "내 밑줄과 메모 1개는 이름 없이 회색으로 남고"가 보임. 방장 화면에서는 밑줄이 회색이고 이름 자리에 "나간 멤버", 기본 글씨체, 고치기 버튼 없음 | PASS |
| U05 | 방장 · 일반 창 | 같은 모임에서 **모임** → **완독 처리** → 확인 창에서 **완독 처리** → 본문 문장을 드래그해 선택 | 상단 상태가 "완독", 모임 패널에 "완독한 모임이에요. 메모는 읽기만 할 수 있어요.", 문장을 고르면 **메모 남기기** 대신 "완독한 모임에는 메모를 남길 수 없어요."가 보임 | PASS |
| U06 | 방장 · 일반 창(배포 서버) | <http://s.jedutools.io:24025> → LMS의 방장 계정으로 로그인 → 「봄·봄 함께 읽기 (예시)」 → 구간 1 | 로컬 U03과 같게 구간 1에 멤버의 구간 3 메모가 없음. 서버 재부팅 뒤에도 로그인과 메모가 그대로 유지됨 | PASS(2026-12-01 배포·재부팅 확인, 2026-12-02 `/api/health` 200 재확인) |

##### 화면 캡처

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

### 3. 트랜잭션과 동시성 개념

#### 3-1. 모임 만들기

`createGroup()`은 EPUB 구조를 메모리에서 먼저 검사한 뒤, 한 트랜잭션에서 책 → 모임(초대 코드가 겹치면 다시 생성) → 방장 멤버십 → 진행 위치를 만들고 마지막에 파일을 씁니다. 파일 쓰기가 실패하면 트랜잭션이 롤백되고, 파일을 쓴 뒤 DB가 실패하면 쓴 파일을 지웁니다. 테스트는 저장소 객체를 주입해 두 실패 지점을 일부러 만들고 DB와 파일이 모두 남지 않는 것을 확인합니다.

#### 3-2. 참가(FOR UPDATE)

정원이 한 자리 남았을 때 두 사람이 동시에 참가하면 둘 다 인원을 5명으로 읽고 들어올 수 있습니다. 참가 트랜잭션은 먼저 모임 행을 `SELECT ... FOR UPDATE`로 잠그므로 같은 모임의 참가 요청은 한 명씩 처리되고, 뒤 요청은 앞 요청이 커밋한 인원을 다시 셉니다. 내 닉네임·색 변경과 나가기도 같은 잠금을 잡습니다. `(모임, 사용자)`, `(모임, 색)`, `(모임, 닉네임)` 유일 제약은 잠금을 우회하는 경로가 생겨도 중복을 막는 마지막 방어선입니다. 통합 테스트에서 방장 1명인 모임에 8명이 동시에 참가하면 5명만 성공하고 색이 겹치지 않습니다.

#### 3-3. 상태 전이(version)

`groups.version`은 낙관적 잠금 값입니다. 화면은 마지막으로 본 version을 함께 보내고, 서버는 `WHERE status = 이전 상태 AND version = 본 값` 조건으로 UPDATE합니다. 완독 처리를 동시에 두 번 보내면 먼저 커밋한 요청만 행을 바꾸고 나머지는 바뀐 행이 0개라 409 `VERSION_CONFLICT`를 받습니다. 메모 작성·수정·삭제는 모임 행을 `FOR SHARE`로 잠근 채 상태를 확인하므로 완독 처리와 동시에 와도 상태 확인과 저장 사이에 상태가 바뀌지 않습니다. 진행 위치는 내 `reading_progress` 행을 `FOR UPDATE`로 잠그고 비교해, 같은 사람이 탭 두 개에서 보내도 뒤로 가지 않습니다.

#### 3-4. 영속성

계정, 세션, 모임, 멤버십, 진행 위치, 밑줄은 PostgreSQL에, 책 파일과 표지는 업로드 볼륨에 저장합니다. 두 볼륨은 컨테이너를 다시 만들어도 유지되고, app과 db는 `restart: unless-stopped`로 재부팅 뒤 스스로 다시 뜹니다. 마이그레이션은 app 시작과 시드에서 PostgreSQL advisory lock을 잡고 적용하므로 동시에 실행돼도 한 번만 적용됩니다.

### 4. 검증 범위와 AI 활용

- 검증은 macOS(Apple Silicon), Docker 29.9.3·Compose 5.7.0, Node.js v22.23.5에서 수행했습니다. 통합 테스트는 메모리(tmpfs)에만 데이터를 두는 테스트 DB를 사용했고, E2E는 별도 compose 프로젝트로 띄운 스택에서 실행했습니다.
- **JCloud 배포:** 서버(Ubuntu 24.04, 메모리 2GB, 디스크 여유 약 4GB)에서는 빌드하지 않습니다. Mac에서 `docker buildx`로 linux/amd64 이미지를 만들고 `docker save | gzip`으로 옮겨 서버에서 `docker load` 후 `compose.prod.yaml`로 띄웁니다. 서버의 80번 포트가 밖의 `s.jedutools.io:24025`로 연결됩니다. 절차와 배포 기록은 [docs/deploy.md](docs/deploy.md)에 있습니다.
- **AI 활용:** Anthropic의 Claude Code를 코딩 도구로 사용했습니다. `server/services`의 인증·모임·참가·나가기·읽기 로직과 트랜잭션 처리, `lib/cfi.ts`의 위치 비교, 화면 컴포넌트, 단위·통합·E2E 테스트, Docker 구성과 배포 스크립트를 Claude Code로 구현했습니다. README·보고서 초안과 ERD·상태 전이 그림 작성에도 AI를 활용했습니다. 서비스 기획과 업무 규칙(스포일러 기준, 나가기 정책, 정원, 계정 글씨체)은 직접 결정했고, 단계마다 결과를 실행하고 화면을 직접 확인한 뒤 고칠 점을 다시 지시했습니다.
- **예시 책 출처:** `seed/bombom.epub`은 김유정 「봄·봄」(1935, 퍼블릭 도메인)의 한국어 위키문헌 본문([리비전 458652](https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652))으로 만들었습니다. 위키문헌 본문은 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)(저작자: 위키문헌 기여자)이며 이 EPUB도 같은 조건으로 배포합니다. 원작에는 장 구분이 없어 문단 경계에서 5개 구간으로 나누고 "구간 1~5" 제목을 붙였으며, 본문 문장은 고치지 않았습니다.
