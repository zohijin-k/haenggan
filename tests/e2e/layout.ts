import { expect, type Page } from "@playwright/test";

// 화면 기준(docs/design.md 12절): 가로 스크롤 없음, 누를 수 있는 것은 44px 이상, 입력 글자 16px.
export async function expectLayoutRules(page: Page) {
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
