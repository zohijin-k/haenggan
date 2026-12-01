import { describe, expect, it } from "vitest";
import { ANONYMOUS_LINE_COLOR, ANONYMOUS_TEXT_COLOR, MEMBER_PALETTE, isMemberColor } from "./palette";

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("palette", () => {
  it("멤버 색은 6개이고 서로 다르다", () => {
    expect(MEMBER_PALETTE).toHaveLength(6);
    expect(new Set(MEMBER_PALETTE.map((c) => c.hex)).size).toBe(6);
  });

  it("익명 회색은 팔레트 색과 겹치지 않는다", () => {
    expect(isMemberColor(ANONYMOUS_LINE_COLOR)).toBe(false);
    expect(isMemberColor(ANONYMOUS_TEXT_COLOR)).toBe(false);
  });

  it("'나간 멤버' 글자색은 페이지 바탕과 메모 시트 바탕 모두에서 4.5:1 이상", () => {
    expect(contrast(ANONYMOUS_TEXT_COLOR, "#FAFAFA")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ANONYMOUS_TEXT_COLOR, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });

  it("팔레트 밖의 값은 멤버 색이 아니다", () => {
    expect(isMemberColor("#000000")).toBe(false);
    expect(isMemberColor(MEMBER_PALETTE[0].hex)).toBe(true);
  });
});
