# 행간 설계 확정안

웹서비스설계 Term Project. 이 문서는 구현의 기준이며, 설계가 바뀌면 코드와 같은 커밋에서 함께 고친다.

- 최초 확정: 2026-12-01
- 변경 기록은 문서 끝 "변경 이력"에 남긴다.

## 1. 서비스

소규모 모임이 같은 EPUB을 함께 읽으며 밑줄과 메모를 나눈다. 각자 가장 멀리 읽은 위치까지만 다른 사람의
밑줄·메모가 보여서, 안 읽은 부분이 스포일러되지 않는다. 이 공개 여부는 **서버가 판단해 걸러서** 내려준다.

핵심 흐름: 회원가입·로그인 → EPUB 올리고 모임 만들기(닉네임·색) → 초대 코드/링크 공유 → 친구가 참가 →
각자 읽으며 밑줄·메모 → 읽은 만큼 다른 사람의 메모가 나타남 → 방장이 완독 처리.

## 2. 기술 선택

| 항목 | 선택 | 이유 |
|---|---|---|
| 웹·API | Next.js 14.2 App Router, Route Handlers | 기존 화면을 유지하고 같은 프로세스에서 API 제공 |
| DB | PostgreSQL 17 | 행 잠금, 부분/일반 유일 제약, 트랜잭션 |
| ORM | Drizzle ORM + node-postgres | `FOR UPDATE` 지원, SQL 마이그레이션 파일이 저장소에 남음, 런타임 마이그레이션에 CLI 불필요 |
| 인증 | 직접 구현 | Auth.js credentials는 JWT 세션만 지원해 서버 측 세션 폐기(로그아웃)가 안 됨. 코드량이 작아 설명 가능 |
| 비밀번호 해시 | bcryptjs, cost 12 | 순수 JS라 arm64 개발 기기와 amd64 서버 사이에 네이티브 모듈 문제가 없음 |
| 실시간 | 15초 주기 조회 + 포커스 복귀·내 진행 전진 시 즉시 재조회 | SSE보다 단순, 프록시·타임아웃 영향 없음 |
| 파일 | 서버 볼륨 `/data/uploads` | 멤버 전용 API로만 내려줌. 공개 URL 없음 |
| 테스트 | Vitest(단위·통합, 실제 PostgreSQL), Playwright(E2E) | |
| 런타임 | Node 22 (로컬 `.nvmrc`, Docker `node:22-alpine`) | Node 20은 2026-04 지원 종료 |

## 3. 데이터 모델

```
users            id uuid PK, email text UNIQUE(소문자 저장), password_hash text,
                 note_font text NOT NULL DEFAULT 'gaegu', created_at
auth_sessions    id text PK(토큰의 sha256 hex), user_id FK→users ON DELETE CASCADE,
                 expires_at timestamptz, created_at
books            id uuid PK, title, author?, file_path, cover_path?, size_bytes, spine_count,
                 uploaded_by FK→users, created_at
groups           id uuid PK, invite_code char(6) UNIQUE, name, book_id FK→books UNIQUE,
                 host_id FK→users, status (RECRUITING|READING|FINISHED), version int,
                 created_at, started_at?, finished_at?
memberships      id uuid PK, group_id FK ON DELETE CASCADE, user_id FK, nickname, color, role (HOST|MEMBER), joined_at
                 UNIQUE(group_id,user_id), UNIQUE(group_id,color), UNIQUE(group_id,nickname)
                 CHECK color ∈ 팔레트 6색
highlights       id uuid PK, group_id FK ON DELETE CASCADE,
                 membership_id FK NULL 허용 ON DELETE SET NULL,
                 cfi_range, chapter_href?, selected_text(≤2000), note?(≤1000), created_at, updated_at
reading_progress membership_id PK, FK ON DELETE CASCADE, furthest_cfi?(null = 아직 안 읽음),
                 percentage numeric(0~1), updated_at
```

- 밑줄 색은 행에 복사하지 않고 작성자 멤버십의 현재 색을 쓴다. 색을 바꾸면 내 밑줄 전체가 같이 바뀐다.
- 메모 글씨체(`note_font`)는 계정 단위 설정이다. 모든 모임에서 같다.

## 4. 모임 상태 전이

```
RECRUITING ──[읽기 시작 · 방장]──▶ READING ──[완독 처리 · 방장]──▶ FINISHED (종료, 되돌릴 수 없음)
     │
     └──[삭제 · 방장 · 메모 0개]──▶ (삭제됨)
```

- 이 표에 없는 전환은 409와 이유.
- 전환은 `UPDATE groups SET status=:to, version=version+1 WHERE id=:id AND status=:from AND version=:v`로 한다.
  바뀐 행이 0이면 409(다른 요청이 먼저 바꿈).
- 메모 작성·수정·삭제, 참가, 나가기는 모임 행을 잠근 상태에서 상태를 확인해, 완독 처리와 동시에 와도 직렬화된다.
- 진행 위치 갱신은 모든 상태에서 허용한다(완독 후에도 늦게 읽는 사람이 메모를 발견할 수 있게).
- RECRUITING에서는 메모를 만들 수 없으므로 "메모 0개" 조건은 방어용 이중 검사다. 익명 밑줄도 센다.

## 5. 권한

비로그인 401, 비멤버 404, 권한 없음 403, 상태 불일치 409, 입력 오류 400, 크기 초과 413.
검사 순서는 **인증 → 멤버십(404) → 소유·역할(403) → 상태(409) → 입력·업무 규칙**으로 고정한다.

| 행동 | 누가 | 조건 |
|---|---|---|
| 모임 만들기 | 로그인 사용자 | 유효한 EPUB(zip, mimetype, container.xml, OPF), 30MB 이하 |
| 모임 이름 수정 | 방장 | 완독 전 |
| 참가 | 로그인 사용자 | 올바른 코드, RECRUITING 또는 READING, 활동 멤버 6명 미만, 미참가, 고른 색·닉네임이 비어 있음 |
| 내 닉네임·색 변경 | 본인 | 완독 전, 색은 그 모임에서 비어 있는 색만 |
| 나가기 | 방장이 아닌 멤버 | 완독 전 (6절) |
| 읽기 시작 / 완독 처리 | 방장 | 각각 RECRUITING / READING |
| 모임 삭제 | 방장 | RECRUITING이고 메모 0개. 그 외에는 완독 처리로 대신하라고 안내 |
| 밑줄·메모 작성 | 멤버 | READING, 밑줄의 끝 위치가 내 진행 위치 이하 |
| 메모 수정·삭제 | 작성자 | 완독 전. 익명 밑줄은 누구도 불가(403) |
| 남의 메모 조회 | 멤버 | 서버가 끝 위치 ≤ 내 진행 위치인 것만 내려줌 |
| 책 파일·표지 | 멤버 | |
| 내 계정 설정(글씨체) | 본인 | `/api/auth/me`만 존재하므로 남의 설정은 바꿀 경로가 없음 |

## 6. 나가기

- 멤버십을 실제로 삭제한다. 한 트랜잭션에서 모임 행 `FOR UPDATE` → 상태·역할 확인 → 진행 위치 삭제 → 멤버십 삭제.
  밑줄은 FK `ON DELETE SET NULL`로 작성자가 NULL이 되어 익명으로 남는다.
- 조건: 방장이면 403, FINISHED면 409.
- 익명 밑줄 응답은 `author: null`이고 멤버십 id·색·글씨체를 넣지 않는다. 나간 사람이 여러 명이어도 응답으로 구분할 수 없다.
- 화면: 선은 `ANONYMOUS_LINE_COLOR`(#8E8E93), 메모를 열었을 때 이름 자리는 "나간 멤버" 한 단어를
  `ANONYMOUS_TEXT_COLOR`(#636366, 바탕 #FAFAFA 대비 5.74:1, 흰색 대비 5.99:1)로, 글씨체는 기본(gaegu).
- 익명 밑줄도 스포일러 규칙을 똑같이 적용한다. 수정·삭제는 403.
- 확인 창: "나가면 내 밑줄과 메모 N개는 이름 없이 회색으로 남고, 다시 수정하거나 지울 수 없어요.
  지우고 싶은 메모는 나가기 전에 지워 주세요." N은 내 메모 수(내 메모는 진행 위치와 무관하게 전부 받으므로 클라이언트가 센다).
- 다시 참가하면 새 멤버로 들어온다. 예전 익명 밑줄은 돌아오지 않는다. `left_at`·되살리기 로직은 없다.
- 나가기와 메모 작성이 동시에 오면 FK가 참조 행을 잠근다. 작성이 먼저 커밋되면 그 메모도 익명으로 남고,
  나가기가 먼저 끝나면 작성은 404.

## 7. 스포일러 방지와 CFI 비교

- 진행 위치는 앞으로만 갱신한다. 진행 위치 행을 `FOR UPDATE`로 잠그고 서버에서 비교한다.
  뒤로 가는 갱신은 오류가 아니라 200 `{advanced:false}`.
- 공개 조건: **밑줄의 끝 위치 ≤ 보는 사람의 진행 위치**. 진행 위치는 화면에 보인 페이지의 끝 CFI다.
  범위의 시작점으로 비교하면 페이지 경계에 걸친 문장이 미리 보이므로 끝점을 쓴다.
- 비교 함수 `lib/cfi.ts`는 직접 구현하고 클라이언트·서버가 공유한다.
  - 설계 때 확인: epubjs 0.3.93의 `EpubCFI.compare`는 Node에서 DOM 없이 동작하지만, 빈 문자열과 비교하면 예외 없이 1을 돌려주고
    범위는 시작점으로 비교한다. 잘못된 값이 조용히 통과하므로 서버 판정에 그대로 쓰지 않는다.
  - 파서는 형식을 엄격하게 검사하고, 잘못된 CFI는 400으로 거절한다.
  - 단계 경로를 정수 배열로 바꿔 사전순 비교. 공통 접두부가 같으면 짧은 쪽이 앞. 문자 오프셋이 없으면 그 위치의 맨 앞.
  - 단위 테스트에서 epub.js를 기준(oracle)으로 결과를 대조한다.
- 한계: 진행 위치는 사용자가 보고하는 값이다. 조작해도 스포일러를 당하는 것은 본인뿐이며, 남이 안 읽은 메모를 API로
  빼 갈 방법은 없다. 문자 보정 `[..]`, 치우침 `~`, `@`는 비교에 쓰지 않는다.
- 진행 위치 저장은 짧게 지연되므로, 메모 작성 직전에 클라이언트가 대기 중인 진행 위치를 먼저 보낸다.

## 8. 트랜잭션

| 작업 | 내용 |
|---|---|
| 모임 만들기 | EPUB 메모리 검증 → 트랜잭션: 책 → 모임(코드 충돌 시 재생성) → 방장 멤버십 → 진행 위치 → 파일 쓰기. 파일 쓰기 실패면 롤백, 커밋 실패면 파일 삭제. 저장소는 주입받아 테스트에서 실패를 일으킨다 |
| 참가 | 모임 `FOR UPDATE` → 상태·정원·중복 확인 → 색(없으면 비어 있는 첫 색) → 멤버십 + 진행 위치. 유일 제약 위반(23505)은 409 |
| 나가기 | 6절 |
| 진행 위치 | 진행 위치 행 `FOR UPDATE` → 비교 → 갱신 |

## 9. API

오류 본문은 `{ "error": { "code": "GROUP_FULL", "message": "모임 인원이 가득 찼어요(6/6)" } }`. message는 화면에 그대로 띄운다.

| 메서드·경로 | 누가 | 비고 |
|---|---|---|
| `POST /api/auth/signup` {email, password} | 누구나 | 201 + 쿠키. 400 형식, 409 이미 가입 |
| `POST /api/auth/login` {email, password} | 누구나 | 200 + 쿠키. 401(어느 쪽이 틀렸는지 구분하지 않음) |
| `POST /api/auth/logout` | 로그인 | 204, 세션 행 삭제 |
| `GET /api/auth/me` | 로그인 | `{id, email, noteFont}` |
| `PATCH /api/auth/me` {noteFont} | 본인 | 400 목록에 없는 글씨체 |
| `GET /api/groups` | 로그인 | 내 모임 목록, 상태, 역할, 내 진행률 |
| `POST /api/groups` multipart(epub, name, nickname, color) | 로그인 | 201 `{code}`. 400 EPUB 아님, 413 |
| `GET /api/groups/by-code/:code` | 로그인 | 참가 화면 미리보기(책 제목, 상태, 인원, 남은 색, 내가 멤버인지). 404 |
| `GET /api/groups/:code` | 멤버 | 모임, 멤버, 각자 진행률(남의 CFI는 보내지 않고 %만) |
| `PATCH /api/groups/:code` {name, version} | 방장 | 409 완독·version 불일치 |
| `POST /api/groups/:code/status` {to, version} | 방장 | 409 허용되지 않은 전환 |
| `DELETE /api/groups/:code` | 방장 | 409 + "완독 처리로 마무리해 주세요" |
| `POST /api/groups/:code/members` {nickname, color} | 로그인 | 409 상태·정원·중복·선점 |
| `PATCH /api/groups/:code/members/me` {nickname?, color?} | 본인 | 409 완독·사용 중인 색 |
| `DELETE /api/groups/:code/members/me` | 방장 외 멤버 | 403 방장, 409 완독 |
| `GET /api/groups/:code/book`, `/cover` | 멤버 | `Cache-Control: private` |
| `PUT /api/groups/:code/progress` {cfi, percentage} | 멤버 | 400 CFI 형식, 뒤로 가면 `{advanced:false}` |
| `GET /api/groups/:code/highlights` | 멤버 | 내 것 전부 + 끝 ≤ 내 진행 위치인 남의 것 |
| `POST /api/groups/:code/highlights` | 멤버 | 409 READING 아님, 409 아직 읽지 않은 위치 |
| `PATCH`/`DELETE /api/groups/:code/highlights/:id` | 작성자 | 404 비멤버, 403 남의 것·익명, 409 완독 |

밑줄 응답 형태:

```jsonc
// 작성자가 있는 밑줄
{ "id": "…", "cfiRange": "…", "selectedText": "…", "note": "…", "createdAt": "…", "updatedAt": "…",
  "author": { "membershipId": "…", "nickname": "…", "color": "#5c6b4f", "noteFont": "nanum-pen", "isMe": false } }
// 익명 밑줄: 작성자를 추정할 수 있는 키(멤버십 id, 색, 글씨체)를 넣지 않는다
{ "id": "…", "cfiRange": "…", "selectedText": "…", "note": "…", "createdAt": "…", "updatedAt": "…", "author": null }
```

### 9-1. 오류 코드

| 상태 | code | 언제 |
|---|---|---|
| 400 | `EPUB_INVALID`, `EPUB_REQUIRED`, `NICKNAME_INVALID`, `COLOR_INVALID`, `GROUP_NAME_INVALID`, `CFI_INVALID`, `CFI_OUT_OF_BOOK`, `PERCENTAGE_INVALID`, `SELECTED_TEXT_REQUIRED`, `NOTE_TOO_LONG`, `VERSION_REQUIRED`, `STATUS_INVALID`, `NOTHING_TO_UPDATE` | 입력 형식 |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 로그인 필요, 로그인 실패 |
| 403 | `NOT_HOST`, `HOST_CANNOT_LEAVE`, `NOT_AUTHOR`, `ANONYMOUS_HIGHLIGHT` | 역할·소유권 |
| 404 | `GROUP_NOT_FOUND`(없는 코드·비멤버 공통), `HIGHLIGHT_NOT_FOUND`, `FILE_NOT_FOUND` | |
| 409 | `INVALID_TRANSITION`, `VERSION_CONFLICT`, `GROUP_FINISHED`, `GROUP_STARTED`, `HAS_HIGHLIGHTS`, `GROUP_NOT_READING`, `BEYOND_PROGRESS`, `GROUP_FULL`, `ALREADY_MEMBER`, `COLOR_TAKEN`, `NICKNAME_TAKEN`, `EMAIL_TAKEN` | 상태·업무 규칙 |
| 413 | `EPUB_TOO_LARGE`, `PAYLOAD_TOO_LARGE` | 크기 |

## 10. 인증과 화면 흐름

- 회원가입은 이메일과 비밀번호만 받는다. 이메일은 앞뒤 공백 제거 후 소문자로 저장한다. 비밀번호는 8자 이상, 72바이트 이하(bcrypt 한계).
- 세션: 32바이트 무작위 토큰. DB에는 sha256만 저장한다. 쿠키 값은 `토큰.HMAC-SHA256(토큰, SESSION_SECRET)`.
  httpOnly, SameSite=Lax, Path=/, Max-Age 30일, 만료 30일 고정(로그인 시점부터).
  `Secure`는 `COOKIE_SECURE` 환경변수로 켠다(HTTPS 배포에서 true, HTTP 배포·로컬에서 false).
- 미들웨어(Edge)는 쿠키 서명만 확인해 페이지 접근을 거르고, 실제 세션 유효성(만료·폐기)은 Node 런타임의 라우트에서 DB로 확인한다.
- 초대 링크 `/join/{코드}`: 로그인 전이면 `/login?next=/join/{코드}`로 보내고, 회원가입으로 이동해도 `next`를 유지한다.
  끝나면 그 모임의 참가 화면(닉네임·색 선택)으로 돌아온다. `next`는 `/`로 시작하고 `//`·`/\`로 시작하지 않는 경로만 받는다.
  이미 멤버면 바로 읽기 화면으로 간다.
- 화면 경로: `/login`, `/signup`, `/library`, `/new`, `/join`, `/join/[code]`, `/session/[code]`.

## 11. 메모 글씨체

- `users.note_font`, 기본 `gaegu`. 선택지는 `lib/noteFonts.ts`의 목록 한 곳에서 정의한다
  (값, 표시 이름, CSS font-family, 글꼴 라이선스). DB는 text로 저장하고 API에서 목록으로 검증하므로,
  글꼴을 추가할 때 마이그레이션 없이 목록과 `@fontsource` import만 고친다.
- 현재 선택지: 동글 `gaegu`(Gaegu, OFL), 펜글씨 `nanum-pen`(Nanum Pen Script, OFL), 또박 `gowun`(Gowun Dodum, OFL).
  추가 글꼴은 OFL 등 웹 임베딩이 허용된 것만.
- 밑줄·메모 응답에 작성자의 `noteFont`를 넣고, 모든 사람의 화면에서 작성자의 글씨체로 그린다.
  익명 밑줄은 글씨체 키가 없고 기본 글씨체로 그린다.
- 기기별 localStorage 글씨체 설정은 제거한다.

## 12. 제거·숨김

- 제거: `@supabase/supabase-js`, `lib/supabase.ts`, `supabase/schema.sql`, `lib/identity.ts`와 `device_key`,
  참가 폼의 "이 브라우저에서 다른 사람으로" 분기, 서재의 로컬 "지우기", 자유 색 선택기(6색 견본으로 대체),
  "표지 직접 올리기"(서버가 EPUB에서 추출), Supabase·Vercel 안내, 기기별 글씨체 설정.
- 숨김(코드 보존): `components/PdfReader.tsx`, `lib/pdfjs.ts`, `public/pdf.worker.min.mjs`. 업로드는 EPUB만 받는다.
- 화면 기준: 본문 16px, 보조 14px 이상, 버튼·입력 높이 44px 이상, 왼쪽 컬러 테두리 카드·그림자·블러 최소화,
  안내 문구는 필요한 한 줄만, 오류는 그 자리에서 이유 한 줄, 390px에서 읽기·메모 가능.

## 13. 배포

- `docker compose up` 한 번으로 web + db가 뜨고, web이 시작할 때 마이그레이션을 적용한다.
- 업로드는 named volume, DB도 named volume.
- 환경변수는 `.env.example`에 키 이름과 설명만 두고, `scripts/setup-env.sh`·`scripts/setup-env.ps1`로 `.env`를 만든다.
- JCloud 배포 방식과 `COOKIE_SECURE` 판단은 `docs/deploy.md`에 정리한다.
- 웹 이미지는 `Dockerfile`의 다단계 빌드(standalone 출력, `node:22-alpine`, root가 아닌 사용자)로 만든다.

## 14. 일정

| 기간 | 작업 |
|---|---|
| 12/1 | 설계 확정 |
| 12/1–12/3 | 기반 구현: Node 22 고정, Drizzle 스키마·마이그레이션, compose(web+db), 인증, 글씨체 설정, `lib/cfi.ts` |
| 12/4–12/5 | 로그인·회원가입 뼈대로 JCloud 배포 리허설 |
| 12/3–12/8 | 모임·참가·상태 전이·나가기·진행 위치·밑줄, 통합 테스트를 함께 작성 |
| 12/8 | 핵심 흐름 점검 |
| 12/8–12/11 | 예외 처리, E2E, 화면 정리 |
| 12/12–12/14 | 최종 배포, 다른 컴퓨터에서 접속 확인 |
| 12/15–12/18 | README, 보고서, 시연 영상, 제출 |

## 변경 이력

- 2026-12-01 설계 확정. 나가기는 멤버십 삭제 + 익명 밑줄(사용자 결정). 메모 글씨체를 계정 설정으로(사용자 결정).
  "나간 멤버" 글자색은 대비 4.5:1 이상인 별도 상수. JCloud 리허설을 12/4–5로 당김.
- 2026-12-01 기반 구현(인증·DB·compose) 중 정한 것:
  - 마이그레이션은 `instrumentation.ts`(Node 런타임에서만 `instrumentation.node.ts`)가 서버 시작 때 적용하고, 실패하면 프로세스를 끝낸다.
  - 회원가입은 계정과 첫 세션을 한 트랜잭션에서 만든다.
  - `BCRYPT_COST`(기본 12, 4~15) 환경변수를 둔다. 통합 테스트만 4로 낮춘다.
  - 통합 테스트 DB(`db-test`)는 로컬 loopback·tmpfs 전용이라 고정 계정(haenggan_test)을 compose에 둔다. 실제 비밀값이 아니다.
    테스트 준비 코드는 접속 대상이 로컬의 `*test*` DB가 아니면 시작하지 않는다.
  - 배포 방식과 `COOKIE_SECURE` 판단은 `docs/deploy.md`.
- 2026-12-01 모임·진행 위치·밑줄 구현 중 정한 것:
  - 진행률: 위치는 앞으로만 간다. 다만 가장 먼 위치와 정확히 같은 위치에서 진행률만 더 높게 오면 진행률만 올린다
    (epub.js가 첫 화면을 띄운 뒤에 위치 색인을 만들어서, 첫 보고는 0%이기 때문).
  - 진행 위치·밑줄 CFI는 형식뿐 아니라 책 범위(`/6/2n`, n ≤ spine 수)도 검사한다(400 `CFI_OUT_OF_BOOK`).
  - 모임 삭제 거절은 상태를 먼저 본다: 모집 중이 아니면 `GROUP_STARTED`, 모집 중인데 메모가 있으면 `HAS_HIGHLIGHTS`.
  - 메모 수정·삭제 검사 순서: 비멤버 404 → 이 모임의 메모가 아님 404 → 익명 403(`ANONYMOUS_HIGHLIGHT`) → 남의 것 403 → 완독 409.
  - 같은 문장(같은 CFI)에 여러 사람이 밑줄을 그으면 epub.js가 하나만 그릴 수 있어서 한 줄로 묶고, 누르면 묶인 메모를 모두 보여 준다.
  - 예전 읽기 화면에는 쪽 넘김이 없어서 이전/다음 버튼, 방향키, 목차를 추가했다.
  - 책 파일은 epub.js에 URL 대신 받은 바이트(ArrayBuffer)를 넘긴다(확장자 없는 API 주소를 폴더로 오해하는 문제를 피함).
  - 화면은 서버가 거른 목록을 받고, 그릴 때 `isRevealedAt`으로 한 번 더 확인한다. 비교 오류는 숨김.
- 2026-12-01 배포 준비 중 정한 것:
  - 로그인·회원가입 횟수 제한: (IP, 이메일)마다 15분에 10회, 넘으면 429. `X-Forwarded-For`는 `TRUST_PROXY=true`일 때만 믿는다
    (Next standalone은 이 헤더가 없을 때만 소켓 주소로 채워서, 프록시가 없으면 위조 가능). 기본값에서는 사실상 이메일별로 센다.
  - compose 서비스 이름을 `web`에서 `app`으로 바꿨다. `secrets` 서비스가 DB 비밀번호와 세션 키를 처음 한 번 만들어 볼륨에 두고
    (`.env`가 있으면 그 값), app 진입점이 그 파일에서 `DATABASE_URL`·`SESSION_SECRET`을 만든다. `docker compose up` 한 줄로 뜬다.
  - `/api/health`(DB까지 확인)를 두고 compose healthcheck와 배포 스크립트가 쓴다.
  - 예시 데이터는 `npm run seed`(이미지에는 esbuild로 묶은 `dist/seed.cjs`). 같은 계정·모임을 다시 만들지 않고,
    `--reset`은 예시 모임을 처음 상태로 다시 만든다(진행 위치가 앞으로만 가서).
  - 읽기 화면: epub.js 작업 대기열이 작업마다 animation frame을 기다려 프레임이 느린 환경에서 첫 쪽이 늦었다(1fps에서 4.2초).
    `lib/epubQueueTick.ts`가 Queue의 tick을 "다음 프레임과 50ms 중 먼저"로 바꾼다(라이브러리 파일은 고치지 않음).
  - 밑줄 그룹에 `stroke: none`을 줘서 marks-pane의 클릭 영역 사각형 테두리를 없앴다.
  - 상태 배지는 읽기 화면 머리에만 둔다. 서재·참가 화면·모임 패널은 글자로 상태를 보인다.
  - 배포: `compose.prod.yaml`(메모리 app 768m, db 384m, DB 포트 안 엶), `scripts/server-setup.sh`, `scripts/deploy.sh`
    (Mac에서 buildx → save → scp → load, 서버에서 빌드하지 않음). 자세한 것은 `docs/deploy.md`.
