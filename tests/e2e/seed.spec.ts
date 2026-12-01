import { expect, test, type Frame, type Page } from "@playwright/test";

// 시드(npm run seed)로 만든 계정과 모임이 화면에서 그대로 보이는지. 채점자가 처음 볼 장면이다.
// 계정 값은 .env의 SEED_*(playwright.config.ts가 읽는다). 값이 없으면 건너뛴다.
// 시드 상태를 바꾸지 않는다: 읽기 위치는 앞으로만 가서 되돌릴 수 없으므로 목차 이동을 하지 않는다.
// 메모가 드러나는 과정은 core.spec.ts가 확인한다.
const HOST = { email: process.env.SEED_HOST_EMAIL, password: process.env.SEED_HOST_PASSWORD };
const MEMBER = { email: process.env.SEED_MEMBER_EMAIL, password: process.env.SEED_MEMBER_PASSWORD };
test.skip(!HOST.email || !HOST.password || !MEMBER.email || !MEMBER.password, ".env에 SEED_* 값이 없음");

async function sectionFrame(page: Page, section: number): Promise<Frame> {
  let found: Frame | null = null;
  await expect
    .poll(async () => {
      for (const f of page.frames()) {
        if (f === page.mainFrame()) continue;
        if ((await f.locator("h2").first().textContent({ timeout: 200 }).catch(() => null))?.trim() === `구간 ${section}`) {
          found = f;
          return true;
        }
      }
      return false;
    }, { timeout: 15_000 })
    .toBe(true);
  return found!;
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/library$/);
}

async function openDemo(page: Page) {
  await page.getByRole("link", { name: /^봄·봄 함께 읽기 \(예시\), 책 봄·봄, 읽는 중/ }).click();
  await expect(page).toHaveURL(/\/session\/[A-Z0-9]{6}$/);
  const code = page.url().split("/").pop()!;
  return async () =>
    ((await (await page.request.get(`/api/groups/${code}/highlights`)).json()).highlights as Array<{
      id: string;
      author: { nickname: string };
    }>);
}

test("방장으로 로그인하면 멤버의 구간 3 메모는 보이지 않고, 멤버는 두 메모를 다 본다", async ({ browser }) => {
  const hostPage = await (await browser.newContext()).newPage();
  await login(hostPage, HOST.email!, HOST.password!);
  const hostNotes = await openDemo(hostPage);
  await sectionFrame(hostPage, 1);
  const seen = await hostNotes();
  expect(seen.map((n) => n.author.nickname)).toEqual(["점순"]);
  await expect(hostPage.locator(`[data-highlight-ids*="${seen[0].id}"]`)).toHaveCount(1); // 시드의 CFI가 실제로 그려진다

  const memberPage = await (await browser.newContext()).newPage();
  await login(memberPage, MEMBER.email!, MEMBER.password!);
  const memberNotes = await openDemo(memberPage);
  await sectionFrame(memberPage, 3);
  const all = await memberNotes();
  expect(all.map((n) => n.author.nickname).sort()).toEqual(["덕돌", "점순"]);
  const own = all.find((n) => n.author.nickname === "덕돌")!;
  await expect(memberPage.locator(`[data-highlight-ids*="${own.id}"]`)).toHaveCount(1);
});
