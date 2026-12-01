import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 읽기 화면이 빨리 뜨는지. 브라우저가 프레임을 느리게 그리는 환경(초점 없는 내장 브라우저, 백그라운드 탭)을
// 흉내 내려고 requestAnimationFrame을 초당 1번으로 늦춘다. 고치기 전에는 이 조건에서 첫 문단까지 4.2초였다.
const EPUB = readFileSync(path.join(__dirname, "..", "..", "seed", "bombom.epub"));

async function newGroup(page: Page) {
  const email = `e2e-load-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  expect((await page.request.post("/api/auth/signup", { data: { email, password: "e2e-password-1" } })).status()).toBe(201);
  const res = await page.request.post("/api/groups", {
    multipart: { nickname: "방장", name: "속도", epub: { name: "bombom.epub", mimeType: "application/epub+zip", buffer: EPUB } },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).code as string;
}

async function waitFirstParagraph(page: Page) {
  await expect
    .poll(
      async () => {
        for (const f of page.frames()) {
          if (f === page.mainFrame()) continue;
          if (await f.locator("section p").first().isVisible().catch(() => false)) return true;
        }
        return false;
      },
      { timeout: 20_000, intervals: [50] }
    )
    .toBe(true);
}

test("프레임이 초당 1번만 그려져도 첫 문단이 2초 안에 보이고, 기다리는 동안 안내 문구가 있다", async ({ page }) => {
  const code = await newGroup(page);
  await page.addInitScript(() => {
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb: FrameRequestCallback) => window.setTimeout(() => orig(cb), 1000) as unknown as number;
  });
  const start = Date.now();
  await page.goto(`/session/${code}`);
  await expect(page.getByRole("status").filter({ hasText: "책을 펼치는 중" })).toBeVisible();
  await waitFirstParagraph(page);
  const ms = Date.now() - start;
  console.log(`[측정] ${test.info().project.name} 1fps 첫 문단까지 ${ms}ms`);
  expect(ms).toBeLessThan(2000);
  await expect(page.getByRole("status").filter({ hasText: "책을 펼치는 중" })).toHaveCount(0);
});
