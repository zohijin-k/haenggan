import { describe, expect, it } from "vitest";
import { DEFAULT_AFTER_LOGIN, safeNextPath } from "./safeNext";

describe("safeNextPath", () => {
  it.each(["/join/ABC234", "/library", "/session/ABC234?x=1", "/join/ABC234#top"])("같은 사이트 경로는 그대로: %s", (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it.each([
    ["다른 사이트(//)", "//evil.example/join"],
    ["다른 사이트(/\\)", "/\\evil.example"],
    ["중간의 역슬래시", "/join\\..\\evil"],
    ["절대 URL", "https://evil.example"],
    ["javascript:", "javascript:alert(1)"],
    ["제어 문자", "/join/\tABC"],
    ["상대 경로", "join/ABC234"],
    ["빈 값", ""],
    ["로그인으로 되돌아감", "/login?next=/library"],
    ["회원가입으로 되돌아감", "/signup"],
  ])("거절하고 기본 경로로: %s", (_, p) => {
    expect(safeNextPath(p)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("문자열이 아니면 기본 경로", () => {
    expect(safeNextPath(undefined)).toBe(DEFAULT_AFTER_LOGIN);
    expect(safeNextPath(["/join/ABC234"])).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("/loginhelp처럼 이름만 비슷한 경로는 허용", () => {
    expect(safeNextPath("/loginhelp")).toBe("/loginhelp");
  });
});
