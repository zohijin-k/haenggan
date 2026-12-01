// 모임 접근 공통: 코드 확인(형식이 틀리면 404), 멤버십 확인(비멤버는 404).
// 비멤버에게 403이 아니라 404를 주는 것은 모임이 있는지조차 알려 주지 않기 위해서다.
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { groups, memberships, type Group, type Membership } from "../db/schema";
import { ApiError } from "../http";
import { normalizeInviteCode } from "../../lib/rules";

export const groupNotFound = () => new ApiError(404, "GROUP_NOT_FOUND", "모임을 찾을 수 없어요.");
export const notHost = () => new ApiError(403, "NOT_HOST", "방장만 할 수 있어요.");

export function requireCode(raw: unknown): string {
  const code = normalizeInviteCode(raw);
  if (!code) throw groupNotFound();
  return code;
}

// lock: 트랜잭션 안에서 모임 행을 잠근다. "update"는 참가·나가기처럼 인원·상태를 보고 바꿀 때,
// "share"는 메모 작성처럼 상태만 보고 다른 테이블을 바꿀 때(완독 처리와 직렬화된다).
export async function findGroupByCode(db: DbOrTx, code: string, lock?: "update" | "share"): Promise<Group | null> {
  const q = db.select().from(groups).where(eq(groups.inviteCode, code)).limit(1);
  const [row] = lock ? await q.for(lock) : await q;
  return row ?? null;
}

export async function loadMember(
  db: DbOrTx,
  rawCode: unknown,
  userId: string,
  lock?: "update" | "share"
): Promise<{ group: Group; membership: Membership }> {
  const group = await findGroupByCode(db, requireCode(rawCode), lock);
  if (!group) throw groupNotFound();
  const [membership] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.groupId, group.id), eq(memberships.userId, userId)))
    .limit(1);
  if (!membership) throw groupNotFound();
  return { group, membership };
}
