import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type Frame, type Page } from "@playwright/test";

// 휴대폰(iPhone 14 에뮬레이션, 터치)에서 문장을 길게 눌러 고르고 메모를 남기는 흐름.
// 길게 누르기는 CDP의 터치 제스처(Input.synthesizeTapGesture, 1초)로 만든다.
const EPUB = readFileSync(path.join(__dirname, "..", "..", "seed", "bombom.epub"));

test.skip(({ isMobile, hasTouch }) => !isMobile || !hasTouch, "터치 기기 프로젝트에서만");

async function readingGroup(page: Page) {
  const email = `e2e-touch-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  expect((await page.request.post("/api/auth/signup", { data: { email, password: "e2e-password-1" } })).status()).toBe(201);
  const res = await page.request.post("/api/groups", {
    multipart: { nickname: "방장", name: "터치", epub: { name: "bombom.epub", mimeType: "application/epub+zip", buffer: EPUB } },
  });
  const code = (await res.json()).code as string;
  expect((await page.request.post(`/api/groups/${code}/status`, { data: { to: "READING", version: 0 } })).status()).toBe(200);
  return code;
}

async function bookFrame(page: Page): Promise<Frame> {
  let found: Frame | null = null;
  await expect
    .poll(async () => {
      for (const f of page.frames()) {
        if (f !== page.mainFrame() && (await f.locator("section p").first().isVisible().catch(() => false))) {
          found = f;
          return true;
        }
      }
      return false;
    }, { timeout: 15_000 })
    .toBe(true);
  return found!;
}

test("길게 눌러 문장을 고르고 메모를 남긴다", async ({ page }) => {
  const code = await readingGroup(page);
  await page.goto(`/session/${code}`);
  const frame = await bookFrame(page);

  // 첫 문단 첫 줄의 낱말 위를 1초 동안 누른다. 쪽 나눔(다단) 때문에 문단 전체 상자는 화면 밖 단까지 걸칠 수 있어서
  // 첫 줄의 사각형(getClientRects()[0])을 쓰고, iframe 위치를 더해 화면 좌표로 바꾼다.
  const frameBox = (await page.locator("[data-testid=reader] iframe").first().boundingBox())!;
  const line = await frame.evaluate(() => {
    const r = document.querySelector("section p")!.getClientRects()[0];
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const x = Math.round(frameBox.x + line.x + Math.min(line.width * 0.3, 80));
  const y = Math.round(frameBox.y + line.y + line.height / 2);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.synthesizeTapGesture", { x, y, duration: 1000, tapCount: 1, gestureSourceType: "touch" });

  await expect.poll(() => frame.evaluate(() => document.getSelection()?.toString() ?? "")).not.toBe("");
  const selected = await frame.evaluate(() => document.getSelection()!.toString());
  console.log(`[터치] 고른 글자: "${selected}"`);

  const button = page.getByRole("button", { name: "메모 남기기" });
  await expect(button).toBeVisible();
  await button.tap();
  await page.getByRole("textbox", { name: "메모" }).fill("휴대폰에서 남김");
  await page.getByRole("button", { name: "밑줄 긋기" }).tap();
  await expect(page.getByRole("dialog", { name: "메모 남기기" })).toBeHidden();

  const notes = (await (await page.request.get(`/api/groups/${code}/highlights`)).json()).highlights;
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ note: "휴대폰에서 남김", selectedText: selected.trim() });
  await expect(page.locator(`[data-highlight-ids*="${notes[0].id}"]`)).toHaveCount(1);
  await page.screenshot({ path: "test-results/screens/touch-iphone.png" });
});
