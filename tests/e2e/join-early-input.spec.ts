import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// 스크립트가 붙기 전에 닉네임을 입력해도 그 값으로 참가한다(느린 휴대폰 흉내).
// 고치기 전에는 칸에 글자가 보이는데도 "닉네임을 정해 주세요"가 나왔다.
const EPUB = readFileSync(path.join(__dirname, "..", "..", "seed", "bombom.epub"));
const unique = (p: string) => `e2e-${p}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

test("스크립트가 붙기 전에 입력한 닉네임으로 참가한다", async ({ browser, viewport }) => {
  const hostCtx = await browser.newContext({ viewport });
  const memberCtx = await browser.newContext({ viewport });
  try {
    expect((await hostCtx.request.post("/api/auth/signup", { data: { email: unique("early-host"), password: "e2e-password-1" } })).status()).toBe(201);
    const created = await hostCtx.request.post("/api/groups", {
      multipart: { nickname: "방장", name: "먼저 입력", epub: { name: "bombom.epub", mimeType: "application/epub+zip", buffer: EPUB } },
    });
    expect(created.status()).toBe(201);
    const code = (await created.json()).code as string;

    expect((await memberCtx.request.post("/api/auth/signup", { data: { email: unique("early-member"), password: "e2e-password-1" } })).status()).toBe(201);
    const page = await memberCtx.newPage();

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/_next/static/chunks/**", async (route) => {
      await gate;
      await route.continue();
    });

    await page.goto(`/join/${code}`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("이 모임에서 쓸 내 닉네임").fill("먼저씀");
    release();
    await page.waitForLoadState("networkidle");
    await expect(page.getByLabel("이 모임에서 쓸 내 닉네임")).toHaveValue("먼저씀");
    await page.getByRole("button", { name: "참가하기" }).click();
    await expect(page).toHaveURL(new RegExp(`/session/${code}$`));

    const members = await hostCtx.request.get(`/api/groups/${code}`);
    expect(JSON.stringify(await members.json())).toContain("먼저씀");
  } finally {
    await hostCtx.close();
    await memberCtx.close();
  }
});
