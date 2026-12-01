import { describe, expect, it } from "vitest";
import { MEMBER_PALETTE } from "./palette";
import {
  GROUP_CAPACITY,
  TRANSITIONS,
  canWriteHighlights,
  checkGroupName,
  checkNickname,
  normalizeInviteCode,
  pickColor,
  transitionError,
  type GroupStatus,
} from "./rules";

const ALL: GroupStatus[] = ["RECRUITING", "READING", "FINISHED"];

describe("상태 전이 표", () => {
  it("허용되는 전환은 모집 중→읽는 중, 읽는 중→완독 두 가지뿐이다", () => {
    const allowed = ALL.flatMap((from) => ALL.filter((to) => transitionError(from, to) === null).map((to) => `${from}->${to}`));
    expect(allowed).toEqual(["RECRUITING->READING", "READING->FINISHED"]);
  });

  it("완독은 종료 상태라 어디로도 갈 수 없다", () => {
    expect(TRANSITIONS.FINISHED).toEqual([]);
    for (const to of ALL) expect(transitionError("FINISHED", to)).toBe("완독한 모임은 상태를 바꿀 수 없어요.");
  });

  it("거절할 때는 이유를 한 줄로 준다", () => {
    expect(transitionError("RECRUITING", "FINISHED")).toBe("읽기 시작 전에는 완독 처리할 수 없어요.");
    expect(transitionError("READING", "READING")).toBe("이미 읽는 중이에요.");
    expect(transitionError("READING", "RECRUITING")).toBe("모집 중으로 되돌릴 수 없어요.");
  });

  it("메모는 읽는 중일 때만 쓸 수 있다", () => {
    expect(canWriteHighlights("READING")).toBeNull();
    expect(canWriteHighlights("RECRUITING")).toBe("읽기 시작 전에는 메모를 남길 수 없어요.");
    expect(canWriteHighlights("FINISHED")).toBe("완독한 모임에는 메모를 남길 수 없어요.");
  });
});

describe("색 배정", () => {
  const hex = MEMBER_PALETTE.map((c) => c.hex);

  it("정원은 색 개수와 같은 6명", () => {
    expect(GROUP_CAPACITY).toBe(6);
  });
  it("원하는 색이 없으면 비어 있는 첫 색", () => {
    expect(pickColor([hex[0], hex[1]])).toEqual({ ok: true, color: hex[2] });
  });
  it("원하는 색이 비어 있으면 그 색", () => {
    expect(pickColor([hex[0]], hex[4])).toEqual({ ok: true, color: hex[4] });
  });
  it("원하는 색이 이미 쓰이면 TAKEN", () => {
    expect(pickColor([hex[0]], hex[0])).toEqual({ ok: false, reason: "TAKEN" });
  });
  it("팔레트 밖의 색은 INVALID", () => {
    expect(pickColor([], "#000000")).toEqual({ ok: false, reason: "INVALID" });
  });
  it("6색이 모두 쓰이면 FULL", () => {
    expect(pickColor(hex)).toEqual({ ok: false, reason: "FULL" });
  });
});

describe("입력 검사", () => {
  it("초대 코드는 대문자로 바꾸고 헷갈리는 문자는 거절한다", () => {
    expect(normalizeInviteCode(" abc234 ")).toBe("ABC234");
    expect(normalizeInviteCode("ABC23")).toBeNull();
    expect(normalizeInviteCode("ABC2340")).toBeNull();
    expect(normalizeInviteCode("ABCDE0")).toBeNull(); // 0
    expect(normalizeInviteCode("ABCDEI")).toBeNull(); // I
    expect(normalizeInviteCode(123456)).toBeNull();
  });

  it("닉네임은 공백을 정리하고 1~12자, '나간 멤버'는 쓸 수 없다", () => {
    expect(checkNickname("  점순  이 ")).toEqual({ ok: true, value: "점순 이" });
    expect(checkNickname("")).toMatchObject({ ok: false });
    expect(checkNickname("가".repeat(13))).toMatchObject({ ok: false });
    expect(checkNickname("가".repeat(12))).toMatchObject({ ok: true });
    expect(checkNickname("나간 멤버")).toMatchObject({ ok: false });
    expect(checkNickname("탭\t문자")).toMatchObject({ ok: true, value: "탭 문자" });
    expect(checkNickname("\u0007벨")).toMatchObject({ ok: false });
  });

  it("모임 이름은 1~40자", () => {
    expect(checkGroupName(" 봄봄 읽기 ")).toEqual({ ok: true, value: "봄봄 읽기" });
    expect(checkGroupName("")).toMatchObject({ ok: false });
    expect(checkGroupName("가".repeat(41))).toMatchObject({ ok: false });
  });
});
