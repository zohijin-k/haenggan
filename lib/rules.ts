// 모임 업무 규칙 중 DB 없이 판단할 수 있는 것들. 서버가 최종 판단하고, 화면은 같은 함수로 버튼을 숨긴다.
// 근거: docs/design.md 4·5절.
import { MEMBER_PALETTE, ANONYMOUS_LABEL, type MemberColor } from "./palette";

export const GROUP_CAPACITY = MEMBER_PALETTE.length; // 색 6개 = 정원 6명

export type GroupStatus = "RECRUITING" | "READING" | "FINISHED";

export const STATUS_LABEL: Record<GroupStatus, string> = {
  RECRUITING: "모집 중",
  READING: "읽는 중",
  FINISHED: "완독",
};

// 상태 전이 표. 여기 없는 전환은 모두 거절한다.
export const TRANSITIONS: Record<GroupStatus, readonly GroupStatus[]> = {
  RECRUITING: ["READING"],
  READING: ["FINISHED"],
  FINISHED: [],
};

// 허용되면 null, 아니면 화면에 띄울 이유 한 줄.
export function transitionError(from: GroupStatus, to: GroupStatus): string | null {
  if (TRANSITIONS[from].includes(to)) return null;
  if (from === "FINISHED") return "완독한 모임은 상태를 바꿀 수 없어요.";
  if (from === to) return to === "READING" ? "이미 읽는 중이에요." : "이미 모집 중이에요.";
  if (from === "RECRUITING" && to === "FINISHED") return "읽기 시작 전에는 완독 처리할 수 없어요.";
  if (to === "RECRUITING") return "모집 중으로 되돌릴 수 없어요.";
  return "지금 상태에서는 바꿀 수 없어요.";
}

export function canWriteHighlights(status: GroupStatus): string | null {
  if (status === "READING") return null;
  return status === "RECRUITING"
    ? "읽기 시작 전에는 메모를 남길 수 없어요."
    : "완독한 모임에는 메모를 남길 수 없어요.";
}

// 초대 코드: 헷갈리는 문자(0/O, 1/I/L)를 뺀 31자 중 6자리 (lib/sessionCode.ts와 같은 알파벳)
export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const INVITE_CODE_RE = new RegExp(`^[${INVITE_CODE_ALPHABET}]{6}$`);

export function normalizeInviteCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return INVITE_CODE_RE.test(code) ? code : null;
}

export const NICKNAME_MAX = 12;

// 닉네임 검사. 통과하면 다듬은 값, 아니면 이유 한 줄.
export function checkNickname(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  const value = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!value) return { ok: false, message: "닉네임을 입력해 주세요." };
  if ([...value].length > NICKNAME_MAX) return { ok: false, message: `닉네임은 ${NICKNAME_MAX}자 이하로 정해 주세요.` };
  if (/[\u0000-\u001f\u007f]/.test(value)) return { ok: false, message: "닉네임에 쓸 수 없는 문자가 있어요." };
  if (value === ANONYMOUS_LABEL) return { ok: false, message: `"${ANONYMOUS_LABEL}"은 닉네임으로 쓸 수 없어요.` };
  return { ok: true, value };
}

export const GROUP_NAME_MAX = 40;

export function checkGroupName(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  const value = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!value) return { ok: false, message: "모임 이름을 입력해 주세요." };
  if ([...value].length > GROUP_NAME_MAX) return { ok: false, message: `모임 이름은 ${GROUP_NAME_MAX}자 이하로 정해 주세요.` };
  return { ok: true, value };
}

// 비어 있는 색 중 하나를 고른다. 원하는 색이 있으면 그 색이 비어 있을 때만 준다.
export function pickColor(
  taken: readonly string[],
  requested?: string | null
): { ok: true; color: MemberColor } | { ok: false; reason: "FULL" | "TAKEN" | "INVALID" } {
  const free = MEMBER_PALETTE.map((c) => c.hex).filter((hex) => !taken.includes(hex));
  if (requested !== undefined && requested !== null && requested !== "") {
    const match = MEMBER_PALETTE.find((c) => c.hex === requested);
    if (!match) return { ok: false, reason: "INVALID" };
    return free.includes(match.hex) ? { ok: true, color: match.hex } : { ok: false, reason: "TAKEN" };
  }
  return free.length ? { ok: true, color: free[0] } : { ok: false, reason: "FULL" };
}
