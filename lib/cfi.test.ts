import { describe, expect, it } from "vitest";
import { EpubCFI } from "epubjs";
import { CfiError, compareCfi, isAdvance, isRevealedAt, isValidCfi, parseCfi } from "./cfi";

const P = (s: string) => `epubcfi(${s})`;

describe("parseCfi", () => {
  it("위치 하나를 정수 단계와 오프셋으로 읽는다", () => {
    const c = parseCfi(P("/6/4[chap01]!/4/2/1:10"));
    expect(c.isRange).toBe(false);
    expect(c.start).toEqual({ steps: [6, 4, 4, 2, 1], offset: 10 });
    expect(c.end).toEqual(c.start);
  });

  it("범위는 공통 경로에 시작·끝 조각을 붙인다", () => {
    const c = parseCfi(P("/6/4!/4/2,/1:3,/1:20"));
    expect(c.isRange).toBe(true);
    expect(c.start).toEqual({ steps: [6, 4, 4, 2, 1], offset: 3 });
    expect(c.end).toEqual({ steps: [6, 4, 4, 2, 1], offset: 20 });
  });

  it("다른 요소에 걸친 범위", () => {
    const c = parseCfi(P("/6/8!/4/2,/3:5,/7/1:2"));
    expect(c.start).toEqual({ steps: [6, 8, 4, 2, 3], offset: 5 });
    expect(c.end).toEqual({ steps: [6, 8, 4, 2, 7, 1], offset: 2 });
  });

  it("보정 표기 안의 쉼표와 이스케이프는 범위 구분자로 보지 않는다", () => {
    const c = parseCfi(P("/6/4[a,b]!/4[x^]y]/2/1:10[ab,c]"));
    expect(c.isRange).toBe(false);
    expect(c.start).toEqual({ steps: [6, 4, 4, 2, 1], offset: 10 });
  });

  it.each([
    ["빈 문자열", ""],
    ["감싸지 않은 경로", "/6/4!/4/2/1:10"],
    ["쓰레기 값", "garbage"],
    ["본문 위치(!) 없음", P("/6/4")],
    ["조각이 두 개", P("/6/4!/4/2,/1:3")],
    ["조각이 네 개", P("/6/4!/4,/1:3,/1:5,/1:7")],
    ["음수", P("/6/4!/4/-2/1:10")],
    ["숫자 아닌 단계", P("/6/4!/4/x/1:10")],
    ["짝이 안 맞는 대괄호", P("/6/4[abc!/4/2/1:10")],
    ["시작이 끝보다 뒤인 범위", P("/6/4!/4/2,/1:20,/1:3")],
    ["너무 큰 숫자", P("/6/4!/4/99999999999/1:10")],
  ])("잘못된 입력은 거절한다: %s", (_, input) => {
    expect(() => parseCfi(input)).toThrow(CfiError);
    expect(isValidCfi(input)).toBe(false);
  });

  it("문자열이 아니면 거절한다", () => {
    expect(isValidCfi(undefined)).toBe(false);
    expect(isValidCfi(12)).toBe(false);
    expect(isValidCfi({})).toBe(false);
  });
});

describe("compareCfi 경계값", () => {
  it("같은 위치는 0", () => {
    expect(compareCfi(P("/6/4!/4/2/1:10"), P("/6/4!/4/2/1:10"))).toBe(0);
  });
  it("보정 표기만 다른 같은 위치도 0", () => {
    expect(compareCfi(P("/6/4[c1]!/4/2/1:10"), P("/6/4!/4/2/1:10[xyz]"))).toBe(0);
  });
  it("같은 문단 안에서는 문자 오프셋으로 비교한다", () => {
    expect(compareCfi(P("/6/4!/4/2/1:9"), P("/6/4!/4/2/1:10"))).toBe(-1);
    expect(compareCfi(P("/6/4!/4/2/1:11"), P("/6/4!/4/2/1:10"))).toBe(1);
  });
  it("다른 장이면 장 순서가 먼저다(앞 장의 깊은 위치 < 뒷 장의 첫 위치)", () => {
    expect(compareCfi(P("/6/4!/4/200/1:999"), P("/6/6!/4/2/1:0"))).toBe(-1);
    expect(compareCfi(P("/6/10!/4/2/1:0"), P("/6/8!/4/2/1:0"))).toBe(1);
  });
  it("단계 번호는 문자열이 아니라 정수로 비교한다(/10 > /9)", () => {
    expect(compareCfi(P("/6/4!/4/10/1:0"), P("/6/4!/4/9/1:0"))).toBe(1);
  });
  it("공통 경로가 같으면 덜 깊은 쪽이 앞이다", () => {
    expect(compareCfi(P("/6/4!/4/2"), P("/6/4!/4/2/1:0"))).toBe(-1);
  });
  it("오프셋이 없으면 그 위치의 맨 앞으로 본다", () => {
    expect(compareCfi(P("/6/4!/4/2/1"), P("/6/4!/4/2/1:0"))).toBe(-1);
  });
});

describe("isRevealedAt (스포일러 판정)", () => {
  const furthest = P("/6/6!/4/10/1:50");

  it("아직 아무것도 안 읽었으면 공개하지 않는다", () => {
    expect(isRevealedAt(P("/6/4!/4/2,/1:0,/1:5"), null)).toBe(false);
  });
  it("앞 장의 밑줄은 공개한다", () => {
    expect(isRevealedAt(P("/6/4!/4/2,/1:0,/1:5"), furthest)).toBe(true);
  });
  it("뒷 장의 밑줄은 공개하지 않는다", () => {
    expect(isRevealedAt(P("/6/8!/4/2,/1:0,/1:5"), furthest)).toBe(false);
  });
  it("끝이 정확히 진행 위치와 같으면 공개한다", () => {
    expect(isRevealedAt(P("/6/6!/4/10,/1:20,/1:50"), furthest)).toBe(true);
  });
  it("시작은 읽은 범위 안이어도 끝이 한 글자라도 넘으면 공개하지 않는다", () => {
    expect(isRevealedAt(P("/6/6!/4/10,/1:20,/1:51"), furthest)).toBe(false);
  });
  it("잘못된 CFI는 공개하지 않는다(안전한 쪽)", () => {
    expect(isRevealedAt("garbage", furthest)).toBe(false);
    expect(isRevealedAt(P("/6/4!/4/2/1:0"), "")).toBe(false);
  });
});

describe("isAdvance (진행 위치는 앞으로만)", () => {
  it("처음 위치는 전진이다", () => {
    expect(isAdvance(P("/6/4!/4/2/1:0"), null)).toBe(true);
  });
  it("뒤로 가거나 같은 위치는 전진이 아니다", () => {
    expect(isAdvance(P("/6/4!/4/2/1:0"), P("/6/6!/4/2/1:0"))).toBe(false);
    expect(isAdvance(P("/6/6!/4/2/1:0"), P("/6/6!/4/2/1:0"))).toBe(false);
  });
  it("앞으로 가면 전진이다", () => {
    expect(isAdvance(P("/6/6!/4/2/1:1"), P("/6/6!/4/2/1:0"))).toBe(true);
  });
  it("잘못된 새 위치는 오류다", () => {
    expect(() => isAdvance("nope", null)).toThrow(CfiError);
    expect(() => isAdvance("nope", P("/6/4!/4/2/1:0"))).toThrow(CfiError);
  });
});

// epub.js를 기준으로 삼아 같은 순서를 내는지 대조한다. 시드를 고정해 결과가 매번 같다.
describe("epub.js EpubCFI.compare와 대조", () => {
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }
  const rand = rng(20261201);
  const pick = (n: number) => Math.floor(rand() * n);
  const even = () => 2 * (1 + pick(5));
  const anyStep = () => 1 + pick(10);

  function randomPath(): string {
    const spine = `/6/${even()}`;
    const depth = 1 + pick(4);
    const inner = Array.from({ length: depth }, (_, i) => `/${i === depth - 1 ? anyStep() : even()}`).join("");
    const offset = rand() < 0.8 ? `:${pick(40)}` : "";
    return `${spine}!/4${inner}${offset}`;
  }
  function randomCfi(): string {
    if (rand() < 0.7) return P(randomPath());
    const base = `/6/${even()}!/4/${even()}`;
    const a = pick(30);
    const b = a + pick(30);
    return P(`${base},/1:${a},/1:${b}`);
  }

  const oracle = new EpubCFI();
  const cases = Array.from({ length: 400 }, () => [randomCfi(), randomCfi()] as const);

  it("무작위 400쌍에서 부호가 같다", () => {
    const mismatches = cases.filter(([a, b]) => Math.sign(oracle.compare(a, b)) !== compareCfi(a, b));
    expect(mismatches).toEqual([]);
  });
});
