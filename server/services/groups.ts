// 모임: 만들기, 목록, 상태 보기, 참가 미리보기, 이름 바꾸기, 상태 전이, 삭제. docs/design.md 4·5·8절.
import { randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { books, groups, highlights, memberships, readingProgress } from "../db/schema";
import { ApiError } from "../http";
import { inspectEpub } from "../epub";
import type { BookStorage } from "../storage";
import { findGroupByCode, groupNotFound, loadMember, notHost, requireCode } from "./access";
import { generateSessionCode } from "../../lib/sessionCode";
import {
  GROUP_CAPACITY,
  checkGroupName,
  checkNickname,
  pickColor,
  transitionError,
  type GroupStatus,
} from "../../lib/rules";
import type { GroupState, GroupSummary, JoinPreview } from "../../lib/apiTypes";

// 테스트에서 "파일은 썼는데 DB가 실패한" 상황을 만들기 위한 지점.
export type CreateGroupFaults = { afterFilesWritten?: () => Promise<void> | void };

export type CreateGroupInput = {
  file: Uint8Array;
  name?: unknown;
  nickname: unknown;
  color?: unknown;
};

const versionConflict = () =>
  new ApiError(409, "VERSION_CONFLICT", "다른 곳에서 먼저 바뀌었어요. 새로고침해 주세요.");

function badRequest(code: string, message: string) {
  return new ApiError(400, code, message);
}

function parseVersion(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
    throw badRequest("VERSION_REQUIRED", "요청 형식이 올바르지 않아요(version).");
  }
  return raw;
}

// 모임 만들기: 책 메타 + 모임 + 방장 멤버십 + 초기 진행 위치를 한 트랜잭션에서 만들고, 마지막에 파일을 쓴다.
// 파일 쓰기가 실패하면 트랜잭션이 롤백되고, 파일을 쓴 뒤 DB가 실패하면 쓴 파일을 지운다.
export async function createGroup(
  db: Db,
  storage: BookStorage,
  userId: string,
  input: CreateGroupInput,
  faults: CreateGroupFaults = {}
): Promise<{ code: string }> {
  const nickname = checkNickname(input.nickname);
  if (!nickname.ok) throw badRequest("NICKNAME_INVALID", nickname.message);
  const color = pickColor([], typeof input.color === "string" ? input.color : null);
  if (!color.ok) throw badRequest("COLOR_INVALID", "고를 수 없는 색이에요.");

  const info = await inspectEpub(input.file);
  const bookTitle = info.title ?? "제목 없는 책";
  const name = checkGroupName(typeof input.name === "string" && input.name.trim() ? input.name : bookTitle);
  if (!name.ok) throw badRequest("GROUP_NAME_INVALID", name.message);

  const bookId = randomUUID();
  const filePath = `books/${bookId}.epub`;
  const coverPath = info.cover ? `covers/${bookId}.${info.cover.ext}` : null;
  const written: string[] = [];

  try {
    return await db.transaction(async (tx) => {
      await tx.insert(books).values({
        id: bookId,
        title: bookTitle,
        author: info.author,
        filePath,
        coverPath,
        sizeBytes: input.file.length,
        spineCount: info.spineCount,
        uploadedBy: userId,
      });

      // 초대 코드가 겹치면(31^6 중 하나라 드물다) 새로 뽑는다.
      let group: { id: string; inviteCode: string } | undefined;
      for (let attempt = 0; attempt < 5 && !group; attempt++) {
        [group] = await tx
          .insert(groups)
          .values({ inviteCode: generateSessionCode(), name: name.value, bookId, hostId: userId })
          .onConflictDoNothing({ target: groups.inviteCode })
          .returning({ id: groups.id, inviteCode: groups.inviteCode });
      }
      if (!group) throw new Error("초대 코드를 만들지 못했어요");

      const [host] = await tx
        .insert(memberships)
        .values({ groupId: group.id, userId, nickname: nickname.value, color: color.color, role: "HOST" })
        .returning({ id: memberships.id });
      await tx.insert(readingProgress).values({ membershipId: host.id });

      await storage.write(filePath, input.file);
      written.push(filePath);
      if (coverPath && info.cover) {
        await storage.write(coverPath, info.cover.data);
        written.push(coverPath);
      }
      await faults.afterFilesWritten?.();
      return { code: group.inviteCode };
    });
  } catch (err) {
    await Promise.all(written.map((p) => storage.remove(p).catch(() => undefined)));
    throw err;
  }
}

export async function listMyGroups(db: DbOrTx, userId: string): Promise<GroupSummary[]> {
  const rows = await db
    .select({
      groupId: groups.id,
      code: groups.inviteCode,
      name: groups.name,
      status: groups.status,
      role: memberships.role,
      bookTitle: books.title,
      bookAuthor: books.author,
      coverPath: books.coverPath,
      myPercentage: readingProgress.percentage,
      createdAt: groups.createdAt,
    })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .innerJoin(books, eq(books.id, groups.bookId))
    .leftJoin(readingProgress, eq(readingProgress.membershipId, memberships.id))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(groups.createdAt));

  const counts = rows.length
    ? await db
        .select({ groupId: memberships.groupId, n: count() })
        .from(memberships)
        .where(inArray(memberships.groupId, rows.map((r) => r.groupId)))
        .groupBy(memberships.groupId)
    : [];
  const countBy = new Map(counts.map((c) => [c.groupId, c.n]));

  // 읽는 중 → 모집 중 → 완독 순, 같은 상태 안에서는 최근에 만든 모임이 먼저
  const order: Record<GroupStatus, number> = { READING: 0, RECRUITING: 1, FINISHED: 2 };
  return rows
    .sort((a, b) => order[a.status] - order[b.status] || b.createdAt.getTime() - a.createdAt.getTime())
    .map((r) => ({
      code: r.code,
      name: r.name,
      status: r.status,
      role: r.role,
      bookTitle: r.bookTitle,
      bookAuthor: r.bookAuthor,
      hasCover: r.coverPath !== null,
      memberCount: countBy.get(r.groupId) ?? 0,
      myPercentage: r.myPercentage ?? 0,
    }));
}

export async function getGroupState(db: DbOrTx, userId: string, rawCode: unknown): Promise<GroupState> {
  const { group, membership } = await loadMember(db, rawCode, userId);
  const [book] = await db.select().from(books).where(eq(books.id, group.bookId));
  const members = await db
    .select({
      membershipId: memberships.id,
      nickname: memberships.nickname,
      color: memberships.color,
      role: memberships.role,
      joinedAt: memberships.joinedAt,
      percentage: readingProgress.percentage,
      furthestCfi: readingProgress.furthestCfi,
    })
    .from(memberships)
    .leftJoin(readingProgress, eq(readingProgress.membershipId, memberships.id))
    .where(eq(memberships.groupId, group.id))
    .orderBy(asc(memberships.joinedAt));

  const mine = members.find((m) => m.membershipId === membership.id)!;
  return {
    code: group.inviteCode,
    name: group.name,
    status: group.status,
    version: group.version,
    capacity: GROUP_CAPACITY,
    book: { title: book.title, author: book.author, hasCover: book.coverPath !== null, spineCount: book.spineCount },
    // 남의 진행 위치는 %만 보낸다. CFI를 보내면 남이 어디까지 읽었는지 정확한 위치가 드러난다.
    members: members.map((m) => ({
      membershipId: m.membershipId,
      nickname: m.nickname,
      color: m.color,
      role: m.role,
      percentage: m.percentage ?? 0,
      isMe: m.membershipId === membership.id,
    })),
    me: {
      membershipId: membership.id,
      role: membership.role,
      nickname: membership.nickname,
      color: membership.color,
      furthestCfi: mine.furthestCfi ?? null,
      percentage: mine.percentage ?? 0,
    },
  };
}

// 참가 화면용 미리보기. 로그인한 사람이면 코드만 알면 볼 수 있다(멤버가 아니어도).
export async function previewByCode(db: DbOrTx, userId: string, rawCode: unknown): Promise<JoinPreview> {
  const group = await findGroupByCode(db, requireCode(rawCode));
  if (!group) throw groupNotFound();
  const [book] = await db.select().from(books).where(eq(books.id, group.bookId));
  const members = await db
    .select({ userId: memberships.userId, color: memberships.color })
    .from(memberships)
    .where(eq(memberships.groupId, group.id));
  return {
    code: group.inviteCode,
    name: group.name,
    status: group.status,
    bookTitle: book.title,
    bookAuthor: book.author,
    memberCount: members.length,
    capacity: GROUP_CAPACITY,
    takenColors: members.map((m) => m.color),
    isMember: members.some((m) => m.userId === userId),
  };
}

export async function renameGroup(
  db: DbOrTx,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<{ name: string; version: number }> {
  const { group, membership } = await loadMember(db, rawCode, userId);
  if (membership.role !== "HOST") throw notHost();
  if (group.status === "FINISHED") throw new ApiError(409, "GROUP_FINISHED", "완독한 모임은 바꿀 수 없어요.");
  const name = checkGroupName(body.name);
  if (!name.ok) throw badRequest("GROUP_NAME_INVALID", name.message);
  const version = parseVersion(body.version);

  const [row] = await db
    .update(groups)
    .set({ name: name.value, version: group.version + 1 })
    .where(and(eq(groups.id, group.id), eq(groups.version, version), eq(groups.status, group.status)))
    .returning({ name: groups.name, version: groups.version });
  if (!row) throw versionConflict();
  return row;
}

// 상태 전이: 방장만, 표에 있는 전환만, 내가 본 version 그대로일 때만.
// UPDATE ... WHERE status = 이전 상태 AND version = 본 값 이라서 동시에 두 번 눌러도 한 번만 바뀐다.
export async function changeStatus(
  db: DbOrTx,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<{ status: GroupStatus; version: number }> {
  const { group, membership } = await loadMember(db, rawCode, userId);
  if (membership.role !== "HOST") throw notHost();
  const to = body.to;
  if (to !== "RECRUITING" && to !== "READING" && to !== "FINISHED") {
    throw badRequest("STATUS_INVALID", "바꿀 상태가 올바르지 않아요.");
  }
  const version = parseVersion(body.version);
  const reason = transitionError(group.status, to);
  if (reason) throw new ApiError(409, "INVALID_TRANSITION", reason);

  const now = new Date();
  const [row] = await db
    .update(groups)
    .set({
      status: to,
      version: group.version + 1,
      ...(to === "READING" ? { startedAt: now } : {}),
      ...(to === "FINISHED" ? { finishedAt: now } : {}),
    })
    .where(and(eq(groups.id, group.id), eq(groups.status, group.status), eq(groups.version, version)))
    .returning({ status: groups.status, version: groups.version });
  if (!row) throw versionConflict();
  return row;
}

// 모임 삭제: 방장, 모집 중, 메모 0개일 때만. 그 밖에는 완독 처리로 마무리하도록 이유를 알려 준다.
export async function deleteGroup(db: Db, storage: BookStorage, userId: string, rawCode: unknown): Promise<void> {
  const files = await db.transaction(async (tx) => {
    const { group, membership } = await loadMember(tx, rawCode, userId, "update");
    if (membership.role !== "HOST") throw notHost();
    if (group.status !== "RECRUITING") {
      throw new ApiError(409, "GROUP_STARTED", "읽기를 시작한 모임은 지울 수 없어요. 완독 처리로 마무리해 주세요.");
    }
    const [{ n }] = await tx.select({ n: count() }).from(highlights).where(eq(highlights.groupId, group.id));
    if (n > 0) {
      throw new ApiError(409, "HAS_HIGHLIGHTS", "메모가 있는 모임은 지울 수 없어요. 완독 처리로 마무리해 주세요.");
    }
    const [book] = await tx.select().from(books).where(eq(books.id, group.bookId));
    await tx.delete(groups).where(eq(groups.id, group.id)); // 멤버십·진행 위치·밑줄은 CASCADE
    await tx.delete(books).where(eq(books.id, book.id));
    return [book.filePath, book.coverPath].filter((p): p is string => p !== null);
  });
  // DB가 커밋된 뒤에 파일을 지운다. 실패해도 DB 일관성에는 영향이 없다(남은 파일은 고아 파일).
  await Promise.all(files.map((p) => storage.remove(p).catch(() => undefined)));
}
