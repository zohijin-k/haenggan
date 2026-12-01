import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "e2e-password-1";
const uniqueEmail = (tag: string) => `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

// 화면 기준(docs/design.md 12절): 가로 스크롤 없음, 누를 수 있는 것은 44px 이상, 입력 글자 16px.
async function expectLayoutRules(page: Page) {
  const width = page.viewportSize()!.width;
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, "가로 스크롤이 생기면 안 된다").toBeLessThanOrEqual(width);

  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("button, input, a"))
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ text: (el.innerText || el.getAttribute("aria-label") || el.tagName).trim(), h: el.getBoundingClientRect().height }))
      .filter((x) => x.h < 44)
  );
  expect(small, "높이 44px 미만인 버튼·입력·링크").toEqual([]);

  const inputFonts = await page.evaluate(() =>
    Array.from(document.querySelectorAll("input")).map((el) => parseFloat(getComputedStyle(el).fontSize))
  );
  for (const size of inputFonts) expect(size).toBeGreaterThanOrEqual(16);
}

test("로그인 전에는 로그인 화면으로 가고, 화면 기준을 지킨다", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "로그인" })).toBeVisible();
  await expectLayoutRules(page);
  await page.screenshot({ path: `test-results/screens/login-${test.info().project.name}.png`, fullPage: true });
});

test("회원가입 → 내 서재 → 글씨체 변경이 새로고침 후에도 남는다 → 로그아웃", async ({ page }) => {
  await page.goto("/signup");
  await expectLayoutRules(page);
  await page.getByLabel("이메일").fill(uniqueEmail("signup"));
  await page.getByLabel(/비밀번호/).fill(PASSWORD);
  await page.getByRole("button", { name: "가입하기" }).click();

  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("heading", { name: "내 서재" })).toBeVisible();
  await expectLayoutRules(page);

  // 세 글씨체가 실제로 불러와져서 대체 글꼴이 아닌 그 글꼴로 그려지는지
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return ["Gaegu", "Nanum Pen Script", "Gowun Dodum"].map((f) => document.fonts.check(`24px "${f}"`, "봄이 왔다"));
  });
  expect(loaded).toEqual([true, true, true]);
  // 버튼 글자가 두 줄로 꺾이지 않는다
  const logoutHeight = await page.getByRole("button", { name: "로그아웃" }).evaluate((el) => el.getBoundingClientRect().height);
  expect(logoutHeight).toBeLessThan(50);

  const pen = page.getByRole("radio", { name: /펜글씨/ });
  await pen.click();
  await expect(pen).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(page.getByRole("radio", { name: /펜글씨/ })).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: `test-results/screens/library-${test.info().project.name}.png`, fullPage: true });

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/library");
  await expect(page).toHaveURL(/\/login\?next=%2Flibrary$/);
});

test("초대 링크로 들어오면 가입 후 그 주소로 돌아온다", async ({ page }) => {
  await page.goto("/join/ABC234");
  await expect(page).toHaveURL(/\/login\?next=%2Fjoin%2FABC234$/);
  await expect(page.getByText("초대받은 모임에 들어가려면 먼저 로그인해 주세요.")).toBeVisible();

  await page.getByRole("link", { name: "회원가입" }).click();
  await expect(page).toHaveURL(/\/signup\?next=%2Fjoin%2FABC234$/);
  await page.getByLabel("이메일").fill(uniqueEmail("invite"));
  await page.getByLabel(/비밀번호/).fill(PASSWORD);
  await page.getByRole("button", { name: "가입하기" }).click();

  // 참가 화면은 다음 단계(R2)에서 만든다. 지금은 돌아온 주소만 확인한다.
  await expect(page).toHaveURL(/\/join\/ABC234$/);
});

test("틀린 비밀번호는 그 자리에서 한 줄로 알려 준다", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("이메일").fill(uniqueEmail("nobody"));
  await page.getByLabel("비밀번호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  // Next.js가 넣는 route announcer도 role="alert"라서 폼 안의 알림만 본다.
  await expect(page.locator("form").getByRole("alert")).toHaveText("이메일 또는 비밀번호가 맞지 않아요.");
  await expectLayoutRules(page);
});
