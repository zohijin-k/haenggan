// 메모 글씨체 목록. 계정 설정(users.note_font)의 허용 값과 화면 표시가 모두 여기서 나온다.
//
// 글꼴을 추가하려면:
//   1. 이 목록에 항목을 하나 더한다(웹 임베딩이 허용된 라이선스만: OFL 등).
//   2. `npm install @fontsource/<글꼴>` 후 app/layout.tsx에 CSS import를 더한다.
//      (lib/noteFonts.test.ts가 목록과 layout의 import가 맞는지 검사한다.)
// DB에는 CHECK가 없으므로 마이그레이션은 필요 없다.

export const NOTE_FONTS = [
  {
    value: "gaegu",
    label: "동글",
    family: `"Gaegu", "Nanum Pen Script", cursive`,
    fontsource: "@fontsource/gaegu",
    license: "OFL-1.1",
  },
  {
    value: "nanum-pen",
    label: "펜글씨",
    family: `"Nanum Pen Script", "Gaegu", cursive`,
    fontsource: "@fontsource/nanum-pen-script",
    license: "OFL-1.1",
  },
  {
    value: "gowun",
    label: "또박",
    family: `"Gowun Dodum", "Pretendard Variable", "Pretendard", sans-serif`,
    fontsource: "@fontsource/gowun-dodum",
    license: "OFL-1.1",
  },
] as const;

export type NoteFont = (typeof NOTE_FONTS)[number]["value"];

export const DEFAULT_NOTE_FONT: NoteFont = "gaegu";

export function isNoteFont(value: unknown): value is NoteFont {
  return typeof value === "string" && NOTE_FONTS.some((f) => f.value === value);
}

// 익명 밑줄처럼 글씨체 정보가 없으면 기본 글씨체로 그린다.
export function noteFontFamily(font: string | null | undefined): string {
  const found = NOTE_FONTS.find((f) => f.value === font);
  return (found ?? NOTE_FONTS[0]).family;
}
