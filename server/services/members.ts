// 멤버: 참가, 내 닉네임·색 바꾸기, 나가기. docs/design.md 5·6·8절.
import { and, count, eq, ne } from "drizzle-orm";
import { PG_UNIQUE_VIOLATION, pgConstraint, pgErrorCode, type Db } from "../db/client";
import { highlights, memberships, readingProgress } from "../db/schema";
import { ApiError } from "../http";
import { findGroupByCode, groupNotFound, loadMember, requireCode } from "./access";
import { GROUP_CAPACITY, checkNickname, pickColor } from "../../lib/rules";

const nicknameTaken = () => new ApiError(409, "NICKNAME_TAKEN", "그 닉네임은 이미 이 모임에서 쓰고 있어요.");
const colorTaken = () => new ApiError(409, "COLOR_TAKEN", "그 색은 이미 다른 사람이 쓰고 있어요.");
const finished = (what: string) => new ApiError(409, "GROUP_FINISHED", `완독한 모임은 ${what}`);

// 유일 제약 위반을 사용자에게 보여 줄 409로 바꾼다. 행 잠금으로 먼저 막지만, 마지막 방어선이다.
function mapUniqueViolation(err: unknown): never {
  if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) {
    const c = pgConstraint(err);
    if (c === "memberships_group_color_uq") throw colorTaken();
    if (c === "memberships_group_nickname_uq") throw nicknameTaken();
    if (c === "memberships_group_user_uq") throw new ApiError(409, "ALREADY_MEMBER", "이미 참가한 모임이에요.");
  }
  throw err;
}

// 참가: 모임 행을 잠근 채 상태·정원·중복을 확인하고, 비어 있는 색으로 멤버와 진행 위치를 만든다.
// 같은 모임에 동시에 참가해도 잠금 때문에 한 명씩 처리되어 정원과 색이 겹치지 않는다.
export async function joinGroup(
  db: Db,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<{ code: string; membershipId: string; color: string; nickname: string }> {
  const code = requireCode(rawCode);
  try {
    return await db.transaction(async (tx) => {
      const group = await findGroupByCode(tx, code, "update");
      if (!group) throw groupNotFound();
      if (group.status === "FINISHED") throw finished("참가할 수 없어요.");

      const members = await tx
        .select({ userId: memberships.userId, nickname: memberships.nickname, color: memberships.color })
        .from(memberships)
        .where(eq(memberships.groupId, group.id));
      if (members.some((m) => m.userId === userId)) {
        throw new ApiError(409, "ALREADY_MEMBER", "이미 참가한 모임이에요.");
      }
      if (members.length >= GROUP_CAPACITY) {
        throw new ApiError(409, "GROUP_FULL", `모임 인원이 가득 찼어요(${members.length}/${GROUP_CAPACITY}).`);
      }

      const nickname = checkNickname(body.nickname);
      if (!nickname.ok) throw new ApiError(400, "NICKNAME_INVALID", nickname.message);
      if (members.some((m) => m.nickname === nickname.value)) throw nicknameTaken();
      const color = pickColor(
        members.map((m) => m.color),
        typeof body.color === "string" ? body.color : null
      );
      if (!color.ok) {
        if (color.reason === "INVALID") throw new ApiError(400, "COLOR_INVALID", "고를 수 없는 색이에요.");
        throw colorTaken();
      }

      const [m] = await tx
        .insert(memberships)
        .values({ groupId: group.id, userId, nickname: nickname.value, color: color.color, role: "MEMBER" })
        .returning({ id: memberships.id });
      await tx.insert(readingProgress).values({ membershipId: m.id });
      return { code: group.inviteCode, membershipId: m.id, color: color.color, nickname: nickname.value };
    });
  } catch (err) {
    mapUniqueViolation(err);
  }
}

export async function updateMyMembership(
  db: Db,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<{ nickname: string; color: string }> {
  try {
    return await db.transaction(async (tx) => {
      // 참가와 같은 잠금을 잡아, 동시에 같은 색을 고르는 경우를 한 명씩 처리한다.
      const { group, membership } = await loadMember(tx, rawCode, userId, "update");
      if (group.status === "FINISHED") throw finished("바꿀 수 없어요.");

      const others = await tx
        .select({ nickname: memberships.nickname, color: memberships.color })
        .from(memberships)
        .where(and(eq(memberships.groupId, group.id), ne(memberships.id, membership.id)));

      const next = { nickname: membership.nickname, color: membership.color };
      if (body.nickname !== undefined) {
        const nickname = checkNickname(body.nickname);
        if (!nickname.ok) throw new ApiError(400, "NICKNAME_INVALID", nickname.message);
        if (others.some((o) => o.nickname === nickname.value)) throw nicknameTaken();
        next.nickname = nickname.value;
      }
      if (body.color !== undefined) {
        const color = pickColor(
          others.map((o) => o.color),
          typeof body.color === "string" ? body.color : "invalid"
        );
        if (!color.ok) {
          if (color.reason === "INVALID") throw new ApiError(400, "COLOR_INVALID", "고를 수 없는 색이에요.");
          throw colorTaken();
        }
        next.color = color.color;
      }
      if (body.nickname === undefined && body.color === undefined) {
        throw new ApiError(400, "NOTHING_TO_UPDATE", "바꿀 내용이 없어요.");
      }

      await tx.update(memberships).set(next).where(eq(memberships.id, membership.id));
      return next;
    });
  } catch (err) {
    mapUniqueViolation(err);
  }
}

export type LeaveFaults = { afterProgressDeleted?: () => Promise<void> | void };

// 나가기: 방장이 아니고 완독 전일 때만. 진행 위치와 멤버십을 한 트랜잭션에서 지운다.
// 밑줄은 FK의 ON DELETE SET NULL로 작성자가 비어 익명으로 남는다(docs/design.md 6절).
export async function leaveGroup(
  db: Db,
  userId: string,
  rawCode: unknown,
  faults: LeaveFaults = {}
): Promise<{ anonymizedHighlights: number }> {
  return db.transaction(async (tx) => {
    const { group, membership } = await loadMember(tx, rawCode, userId, "update");
    if (membership.role === "HOST") throw new ApiError(403, "HOST_CANNOT_LEAVE", "방장은 모임을 나갈 수 없어요.");
    if (group.status === "FINISHED") throw finished("나갈 수 없어요.");

    const [{ n }] = await tx.select({ n: count() }).from(highlights).where(eq(highlights.membershipId, membership.id));
    await tx.delete(readingProgress).where(eq(readingProgress.membershipId, membership.id));
    await faults.afterProgressDeleted?.();
    await tx.delete(memberships).where(eq(memberships.id, membership.id));
    return { anonymizedHighlights: n };
  });
}
