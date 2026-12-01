import { defineConfig, devices } from "@playwright/test";

// E2E는 실제로 띄운 서버(기본: docker compose의 web, http://127.0.0.1:3000)를 대상으로 한다.
//   docker compose up -d --build --wait && npm run test:e2e
// 다른 주소(예: JCloud)를 검사하려면 E2E_BASE_URL을 준다.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mobile-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: false } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    // 휴대폰 터치(길게 눌러 선택). 설치한 브라우저가 Chromium뿐이라 iPhone 설정을 Chromium으로 흉내 낸다.
    { name: "iphone", testMatch: /mobile-touch\.spec\.ts/, use: { ...devices["iPhone 14"], browserName: "chromium" } },
  ],
});
