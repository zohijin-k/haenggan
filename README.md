# 행간 (haenggan)

소규모 모임이 같은 전자책(EPUB)을 함께 읽으며 밑줄과 메모를 나누는 웹 서비스.
각자 가장 멀리 읽은 위치까지만 다른 사람의 밑줄·메모가 보여서, 안 읽은 부분이 스포일러되지 않는다.
이 공개 여부는 서버가 판단해 걸러서 내려준다.

> 웹서비스설계 Term Project로 재구성하는 중이다. 설계는 [docs/design.md](docs/design.md), 배포는 [docs/deploy.md](docs/deploy.md).
> 이 README는 최종 제출 때 다시 정리한다.

## 기술

Next.js 14(App Router, Route Handlers) · React 18 · Tailwind 3 · epub.js · PostgreSQL 17 · Drizzle ORM ·
bcryptjs · Docker Compose · Vitest · Playwright. Node 22(`.nvmrc`).

## 실행 (Docker)

```sh
sh scripts/setup-env.sh          # .env 생성(무작위 비밀값). Windows: powershell -ExecutionPolicy Bypass -File scripts/setup-env.ps1
docker compose up -d --build --wait
```

http://localhost:3000 — web이 시작할 때 DB 마이그레이션(`drizzle/`)을 적용한다.
HTTPS로 서비스할 때만 `.env`의 `COOKIE_SECURE=true`.

## 개발

```sh
nvm use && npm ci
docker compose up -d --wait db   # DB만
npm run dev                       # .env의 DATABASE_URL(localhost:5432) 사용
```

## 테스트

```sh
npm test                          # 단위: CFI 비교, 상태 전이 표, 색 배정, EPUB 검사 등
npm run db:test:up && npm run test:int   # 통합: 실제 PostgreSQL(db-test, tmpfs)에 붙는 API 테스트
docker compose up -d --build --wait && npm run test:e2e   # E2E: Playwright(390px·데스크톱)
```

E2E 브라우저는 처음 한 번 `npx playwright install chromium`으로 받는다.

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

## 제한사항 (진행 중 정리)

- EPUB만 지원한다. 예전 PDF 읽기 코드(`components/PdfReader.tsx`, `lib/pdfjs.ts`)는 남아 있지만 화면에서 쓰지 않는다.
- 진행 위치는 사용자가 보고하는 값이다. 조작해도 스포일러를 당하는 것은 본인뿐이며, 남의 안 읽은 메모를 API로 볼 방법은 없다.
- 실시간 반영은 15초 주기 조회다(창에 돌아오거나 내가 더 읽으면 바로 다시 받는다).
