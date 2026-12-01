## Term Project

###  행간 (온라인 공유 독서 서비스) 
#### 과제 보고서: [보고서 PDF 보기](docs/report.pdf)
#### 시연 영상: [시연 영상 보기](https://drive.google.com/file/d/1-UdsyyjSO1HFFdtIaESMFRhcKkSdz8O7/view?usp=drive_link)

### 1. 서비스 소개

행간은 2~6명의 소모임이 같은 전자책(EPUB)을 함께 읽으며 문장에 밑줄과 메모를 남기는 웹 서비스입니다. 방장이 EPUB을 올려 모임을 만들고 초대 링크로 멤버를 부릅니다.

- **읽은 만큼만 보이는 메모:** 서버가 각자 읽은 가장 먼 위치를 저장하고, 남의 메모는 내가 그 위치까지 읽었을 때만 내려줍니다. 안 읽은 부분의 메모는 개발자 도구로도 볼 수 없습니다.
- **모임 상태:** 모집 중 → 읽는 중 → 완독. 완독한 모임은 읽기 전용입니다.
- **나가기:** 나간 멤버의 메모는 이름 없이 회색으로 남습니다.

배포 주소는 <http://s.jedutools.io:24025>이고, 테스트 계정(방장·멤버)은 LMS에 기재했습니다. 설계, 상태 전이, 트랜잭션, 테스트 결과는 [과제 보고서](docs/report.pdf)에 정리했습니다.

### 2. 주요 기술

| 영역 | 기술 |
| :--- | :--- |
| 화면·API | Next.js 14(App Router), React 18, Tailwind CSS |
| 전자책 | epub.js |
| DB | PostgreSQL 17, Drizzle ORM(참가 시 `FOR UPDATE` 행 잠금, 트랜잭션) |
| 로그인 | 직접 구현(bcrypt, DB 세션, httpOnly 쿠키) |
| 실행·배포 | Docker Compose, JCloud |
| 테스트 | Vitest(단위·통합), Playwright(E2E) |

### 3. 설치 및 실행

**Docker Desktop**만 있으면 됩니다. `.env`는 만들지 않아도 됩니다. 3000(웹)과 5432(DB) 포트가 비어 있어야 합니다.

```bash
git clone https://github.com/zohijin-k/haenggan.git
cd haenggan
docker compose up -d                        # 처음에는 이미지를 빌드하므로 몇 분 걸립니다
docker compose run --rm app npm run seed    # 예시 계정과 모임을 만들고 비밀번호를 출력합니다
```

<http://localhost:3000>에서 시드가 출력한 계정으로 로그인합니다. 비밀번호는 무작위로 만들어지고 시드 출력에만 나옵니다.

| 계정 | 역할 | 예시 모임 「봄·봄 함께 읽기 (예시)」 |
| :--- | :--- | :--- |
| `host@haenggan.test` | 방장(점순) | 구간 1까지 읽음, 구간 1에 메모 1개 |
| `member@haenggan.test` | 멤버(덕돌) | 구간 3까지 읽음, 구간 3에 메모 1개 |

- 방장과 멤버를 동시에 보려면 방장은 브라우저 일반 창, 멤버는 시크릿 창에서 로그인합니다.
- 새 모임을 만들 때는 저장소의 `seed/bombom.epub`을 올립니다.
- 예시 모임을 처음 상태로 되돌리려면(완독 처리나 나가기를 해 본 뒤): `docker compose run --rm app npm run seed -- --reset`
- 전부 지우고 다시 시작하려면(비밀번호를 잊었을 때도): `docker compose down -v` 후 위의 `up`과 `seed`를 다시 실행합니다.
- 환경변수는 모두 선택입니다. `WEB_PORT=3001 DB_PORT=5433 docker compose up -d`처럼 명령 앞에 붙이거나 `.env`에 적습니다([.env.example](.env.example)).
  - `WEB_PORT`, `DB_PORT`: 웹·DB 포트(기본 3000, 5432)
  - `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`: DB 계정(비우면 비밀번호를 무작위로 만듭니다)
  - `SESSION_SECRET`: 로그인 쿠키 서명 키(비우면 무작위로 만듭니다)
  - `COOKIE_SECURE`: HTTPS로 서비스할 때만 `true`
  - `TRUST_PROXY`: 앞에 리버스 프록시가 있을 때만 `true`
  - `SEED_HOST_EMAIL`, `SEED_HOST_PASSWORD`, `SEED_MEMBER_EMAIL`, `SEED_MEMBER_PASSWORD`: 시드 계정(비우면 위 계정과 무작위 비밀번호)
  - `DATABASE_URL`, `UPLOAD_DIR`: 호스트에서 `npm run dev`로 개발할 때만 씁니다

### 4. 테스트

Node 22가 필요합니다(`.nvmrc`). 단위 테스트 외에는 Docker Desktop도 켜 둡니다.

```bash
nvm use && npm ci
npx playwright install chromium            # E2E용 브라우저(처음 한 번)

npm run typecheck && npm run lint          # 타입 검사, 린트
npm test                                   # 단위 테스트
npm run db:test:up && npm run test:int     # 통합 테스트(테스트 전용 DB 컨테이너를 띄움)
npm run test:e2e                           # E2E(위의 docker compose up으로 띄운 http://127.0.0.1:3000 대상)
```

E2E의 시드 확인 테스트는 `.env`에 `SEED_*` 값이 있을 때만 실행됩니다. 결과: 단위 91개, 통합 111개, E2E 19개 통과(2개는 iPhone 전용이라 건너뜀).

### 5. 시연 시나리오

설치 후 아래 순서대로 따라 하면 됩니다. 배포 주소에서도 LMS 계정으로 똑같이 확인할 수 있습니다.

1. **읽은 만큼만 보이는 메모** (방장, 일반 창)
   방장으로 로그인 → 「봄·봄 함께 읽기 (예시)」 → 구간 1에는 내 밑줄만 있고 멤버의 메모는 없습니다. 오른쪽 위 **목차** → **구간 3**으로 가면 첫 문장에 멤버(덕돌)의 밑줄이 나타나고, 누르면 덕돌의 글씨체로 메모가 보입니다.
2. **메모 남기기** (멤버, 시크릿 창)
   멤버로 로그인 → 예시 모임 → 문장을 드래그해 선택 → **메모 남기기** → 메모 입력 → **밑줄 긋기**. 방장 화면을 새로고침하면 그 메모가 보입니다(방장이 그 위치까지 읽었을 때).
3. **모임 만들기와 참가**
   방장: 왼쪽 위 **←**로 내 서재 → **새 모임 만들기** → `seed/bombom.epub` 선택 → 닉네임 입력 → **모임 만들기** → 오른쪽 위 **모임** → **초대 링크 복사**.
   멤버: 시크릿 창 주소창에 초대 링크를 붙여넣기 → 닉네임 입력 → **참가하기**. 방장이 쓰는 색은 ✕로 표시되어 고를 수 없습니다. 방장이 **모임** → **읽기 시작**을 누르면 "읽는 중"이 됩니다.
4. **나가기**
   멤버: 예시 모임 → **모임** → **모임 나가기** → **나가기**. 방장 화면을 새로고침하면 그 밑줄이 회색으로 바뀌고 이름 자리에 "나간 멤버"가 보입니다.
5. **완독 처리**
   방장: 예시 모임 → **모임** → **완독 처리** → **완독 처리**. 상태가 "완독"으로 바뀌고, 문장을 선택하면 "완독한 모임에는 메모를 남길 수 없어요."가 보입니다.

---

예시 책 `seed/bombom.epub`은 김유정 「봄·봄」(1935, 퍼블릭 도메인)의 한국어 위키문헌 본문([리비전 458652](https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652))으로 만들었으며, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)(저작자: 위키문헌 기여자) 조건으로 배포합니다. 원작에 장 구분이 없어 문단 경계에서 5개 구간으로 나눴습니다.
