import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_NOTE_FONT, NOTE_FONTS, isNoteFont, noteFontFamily } from "./noteFonts";

describe("noteFonts", () => {
  it("값이 겹치지 않고 기본 글씨체가 목록에 있다", () => {
    const values = NOTE_FONTS.map((f) => f.value);
    expect(new Set(values).size).toBe(values.length);
    expect(isNoteFont(DEFAULT_NOTE_FONT)).toBe(true);
  });

  it("기존 세 가지 선택지를 유지한다", () => {
    expect(NOTE_FONTS.map((f) => [f.value, f.label])).toEqual([
      ["gaegu", "동글"],
      ["nanum-pen", "펜글씨"],
      ["gowun", "또박"],
    ]);
  });

  it("웹 임베딩이 허용된 라이선스만 쓴다", () => {
    for (const f of NOTE_FONTS) expect(["OFL-1.1", "Apache-2.0"]).toContain(f.license);
  });

  it("목록에 없는 값은 거절하고, 모르는 값은 기본 글씨체로 그린다", () => {
    expect(isNoteFont("comic-sans")).toBe(false);
    expect(isNoteFont(undefined)).toBe(false);
    expect(noteFontFamily(undefined)).toBe(NOTE_FONTS[0].family);
    expect(noteFontFamily("nanum-pen")).toContain("Nanum Pen Script");
  });

  it("목록의 모든 글꼴이 app/layout.tsx에서 불러와진다", () => {
    const layout = readFileSync(path.join(__dirname, "..", "app", "layout.tsx"), "utf8");
    for (const f of NOTE_FONTS) expect(layout).toContain(`"${f.fontsource}/`);
  });
});
