// 참여자별 형광펜/손글씨 색. 감성적이되 채도를 낮춰 종이 위 손글씨 느낌을 유지.
export const MEMBER_PALETTE = [
  { name: "moss", hex: "#5c6b4f" },
  { name: "clay", hex: "#b6674a" },
  { name: "dusk", hex: "#6b5b7b" },
  { name: "amber", hex: "#c99a3e" },
  { name: "teal", hex: "#3f7d75" },
  { name: "rose", hex: "#b05a6b" },
] as const;

export type MemberColor = (typeof MEMBER_PALETTE)[number]["hex"];

export function isMemberColor(value: unknown): value is MemberColor {
  return typeof value === "string" && MEMBER_PALETTE.some((c) => c.hex === value);
}

// 모임을 나간 사람의 밑줄(작성자 NULL). 6색과 구분되는 회색이며, 나간 사람끼리는 구분하지 않는다.
// 선은 옅게, "나간 멤버" 글자는 바탕(#FAFAFA·흰색) 대비 4.5:1 이상이 되도록 더 진하게 쓴다.
export const ANONYMOUS_LINE_COLOR = "#8E8E93"; // #FAFAFA 대비 3.12:1 (선 전용)
export const ANONYMOUS_TEXT_COLOR = "#636366"; // #FAFAFA 대비 5.74:1, #FFFFFF 대비 5.99:1
export const ANONYMOUS_LABEL = "나간 멤버";

export function colorForIndex(i: number) {
  return MEMBER_PALETTE[i % MEMBER_PALETTE.length].hex;
}

export function pickNextColor(usedColors: string[]) {
  const free = MEMBER_PALETTE.find((c) => !usedColors.includes(c.hex));
  return (free ?? MEMBER_PALETTE[usedColors.length % MEMBER_PALETTE.length]).hex;
}

// "#rrggbb" / "#rgb" → "rgba(r, g, b, a)". 파싱 실패하면 원본을 그대로 돌려준다.
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
