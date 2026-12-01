import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type APIResponse } from "@playwright/test";

// 보안 헤더가 페이지·API·정적 파일 모두에 붙고, 그래도 책 화면(epub.js iframe)은 그대로 열린다.
const EPUB = readFileSync(path.join(__dirname, "..", "..", "seed", "bombom.epub"));

function expectSecurityHeaders(res: APIResponse) {
  const h = res.headers();
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-powered-by"]).toBeUndefined();
}

test("보안 헤더가 붙어도 책 화면의 iframe 본문이 보인다", async ({ page }) => {
  const login = await page.request.get("/login");
  expect(login.status()).toBe(200);
  expectSecurityHeaders(login);
  expectSecurityHeaders(await page.request.get("/api/health"));
  expectSecurityHeaders(await page.request.get("/api/auth/me"));

  const blocked: string[] = [];
  page.on("console", (m) => {
    if (/X-Frame-Options|frame-ancestors|Refused to (display|frame)/i.test(m.text())) blocked.push(m.text());
  });

  const email = `e2e-headers-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  expect((await page.request.post("/api/auth/signup", { data: { email, password: "e2e-password-1" } })).status()).toBe(201);
  const res = await page.request.post("/api/groups", {
    multipart: { nickname: "방장", name: "헤더", epub: { name: "bombom.epub", mimeType: "application/epub+zip", buffer: EPUB } },
  });
  expect(res.status()).toBe(201);
  const code = (await res.json()).code as string;

  const doc = await page.goto(`/session/${code}`);
  expect(doc?.status()).toBe(200);
  expect(doc?.headers()["x-frame-options"]).toBe("DENY");
  await expect
    .poll(
      async () => {
        for (const f of page.frames()) {
          if (f === page.mainFrame()) continue;
          if (await f.locator("section p").first().isVisible().catch(() => false)) return true;
        }
        return false;
      },
      { timeout: 20_000, intervals: [100] }
    )
    .toBe(true);
  expect(blocked).toEqual([]);
});
