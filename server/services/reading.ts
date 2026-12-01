// 읽기: 진행 위치(앞으로만), 밑줄·메모(서버 측 스포일러 필터), 책·표지 파일. docs/design.md 6·7절.
import { and, asc, eq } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { books, highlights, memberships, readingProgress, users } from "../db/schema";
import { ApiError } from "../http";
import type { BookStorage } from "../storage";
import { loadMember } from "./access";
import { CfiError, comparePoints, isAdvance, isRevealedAt, parseCfi } from "../../lib/cfi";
import { canWriteHighlights } from "../../lib/rules";
import type { HighlightView, ProgressResult } from "../../lib/apiTypes";

const SELECTED_TEXT_MAX = 2000;
const NOTE_MAX = 1000;

const highlightNotFound = () => new ApiError(404, "HIGHLIGHT_NOT_FOUND", "메모를 찾을 수 없어요.");

// CFI 형식과 책 범위를 확인한다. epub.js의 CFI는 /6(spine)/2n(n번째 항목)으로 시작한다.
function checkCfi(raw: unknown, spineCount: number, what: string): string {
  try {
    const parsed = parseCfi(raw);
    const [spineStep, itemStep] = parsed.start.steps;
    const endItem = parsed.end.steps[1];
    const inBook = (s: number | undefined) => s !== undefined && s >= 2 && s % 2 === 0 && s / 2 <= spineCount;
    if (spineStep !== 6 || !inBook(itemStep) || !inBook(endItem)) {
      throw new ApiError(400, "CFI_OUT_OF_BOOK", "책 범위를 벗어난 위치예요.");
    }
    return raw as string;
  } catch (err) {
    if (err instanceof CfiError) throw new ApiError(400, "CFI_INVALID", `${what} 형식이 올바르지 않아요.`);
    throw err;
  }
}

async function spineCountOf(db: DbOrTx, bookId: string): Promise<number> {
  const [book] = await db.select({ spineCount: books.spineCount }).from(books).where(eq(books.id, bookId));
  return book.spineCount;
}

// 진행 위치는 앞으로만 간다. 뒤로 가는 갱신은 오류가 아니라 그대로 무시한다({advanced:false}).
// 진행 위치 행을 잠그고 비교하므로 같은 사람이 탭 두 개에서 동시에 보내도 뒤로 가지 않는다.
export async function updateProgress(
  db: Db,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<ProgressResult> {
  return db.transaction(async (tx) => {
    const { group, membership } = await loadMember(tx, rawCode, userId);
    const cfi = checkCfi(body.cfi, await spineCountOf(tx, group.bookId), "위치");
    const pct = body.percentage === undefined ? 0 : body.percentage;
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0 || pct > 1) {
      throw new ApiError(400, "PERCENTAGE_INVALID", "진행률은 0과 1 사이여야 해요.");
    }
    const [prev] = await tx
      .select()
      .from(readingProgress)
      .where(eq(readingProgress.membershipId, membership.id))
      .for("update");
    const prevCfi = prev?.furthestCfi ?? null;
    const prevPct = prev?.percentage ?? 0;

    const percentage = Math.max(prevPct, Math.round(pct * 10000) / 10000);
    if (!isAdvance(cfi, prevCfi)) {
      // 위치는 그대로인데 진행률만 새로 계산된 경우(브라우저가 위치 색인을 뒤늦게 끝냄)에는 진행률만 올린다.
      // 위치가 뒤로 간 경우는 아무것도 바꾸지 않는다.
      if (prevCfi !== null && comparePoints(parseCfi(cfi).end, parseCfi(prevCfi).end) === 0 && percentage > prevPct) {
        await tx.update(readingProgress).set({ percentage, updatedAt: new Date() }).where(eq(readingProgress.membershipId, membership.id));
        return { advanced: false, furthestCfi: prevCfi, percentage };
      }
      return { advanced: false, furthestCfi: prevCfi, percentage: prevPct };
    }

    // 진행률은 줄어들지 않게 저장한다(위치 색인 전에는 0이 올 수 있음).
    await tx
      .insert(readingProgress)
      .values({ membershipId: membership.id, furthestCfi: cfi, percentage, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: readingProgress.membershipId,
        set: { furthestCfi: cfi, percentage, updatedAt: new Date() },
      });
    return { advanced: true, furthestCfi: cfi, percentage };
  });
}

type HighlightRow = {
  id: string;
  cfiRange: string;
  chapterHref: string | null;
  selectedText: string;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  membershipId: string | null;
  nickname: string | null;
  color: string | null;
  noteFont: string | null;
};

function toView(row: HighlightRow, myMembershipId: string): HighlightView {
  const base = {
    id: row.id,
    cfiRange: row.cfiRange,
    chapterHref: row.chapterHref,
    selectedText: row.selectedText,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
  if (row.membershipId === null) return { ...base, author: null };
  return {
    ...base,
    author: {
      membershipId: row.membershipId,
      nickname: row.nickname!,
      color: row.color!,
      noteFont: row.noteFont!,
      isMe: row.membershipId === myMembershipId,
    },
  };
}

function selectHighlights(db: DbOrTx) {
  return db
    .select({
      id: highlights.id,
      cfiRange: highlights.cfiRange,
      chapterHref: highlights.chapterHref,
      selectedText: highlights.selectedText,
      note: highlights.note,
      createdAt: highlights.createdAt,
      updatedAt: highlights.updatedAt,
      membershipId: highlights.membershipId,
      nickname: memberships.nickname,
      color: memberships.color,
      noteFont: users.noteFont,
    })
    .from(highlights)
    .leftJoin(memberships, eq(memberships.id, highlights.membershipId))
    .leftJoin(users, eq(users.id, memberships.userId));
}

// 스포일러 필터는 여기서 한다. 내 밑줄은 전부, 남의 밑줄(익명 포함)은 끝 위치가 내 진행 위치 이하인 것만 내려준다.
// 브라우저는 걸러진 목록만 받으므로, 화면을 고쳐도 안 읽은 부분의 메모를 볼 수 없다.
export async function listHighlights(db: DbOrTx, userId: string, rawCode: unknown): Promise<HighlightView[]> {
  const { group, membership } = await loadMember(db, rawCode, userId);
  const [progress] = await db
    .select({ furthestCfi: readingProgress.furthestCfi })
    .from(readingProgress)
    .where(eq(readingProgress.membershipId, membership.id));
  const furthest = progress?.furthestCfi ?? null;

  const rows = await selectHighlights(db).where(eq(highlights.groupId, group.id)).orderBy(asc(highlights.createdAt));
  return rows
    .filter((r) => r.membershipId === membership.id || isRevealedAt(r.cfiRange, furthest))
    .map((r) => toView(r, membership.id));
}

function checkNote(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new ApiError(400, "NOTE_INVALID", "메모 형식이 올바르지 않아요.");
  const note = raw.trim();
  if ([...note].length > NOTE_MAX) throw new ApiError(400, "NOTE_TOO_LONG", `메모는 ${NOTE_MAX}자까지 쓸 수 있어요.`);
  return note || null;
}

export async function createHighlight(
  db: Db,
  userId: string,
  rawCode: unknown,
  body: Record<string, unknown>
): Promise<HighlightView> {
  return db.transaction(async (tx) => {
    // 모임 행을 공유 잠금으로 잡아, 완독 처리와 동시에 와도 상태 확인과 저장 사이에 상태가 바뀌지 않게 한다.
    const { group, membership } = await loadMember(tx, rawCode, userId, "share");
    const statusReason = canWriteHighlights(group.status);
    if (statusReason) throw new ApiError(409, "GROUP_NOT_READING", statusReason);

    const cfiRange = checkCfi(body.cfiRange, await spineCountOf(tx, group.bookId), "밑줄 위치");
    const selectedText = typeof body.selectedText === "string" ? body.selectedText.trim() : "";
    if (!selectedText) throw new ApiError(400, "SELECTED_TEXT_REQUIRED", "밑줄 그을 문장을 골라 주세요.");
    const note = checkNote(body.note);
    const chapterHref = typeof body.chapterHref === "string" ? body.chapterHref.slice(0, 300) : null;

    const [progress] = await tx
      .select({ furthestCfi: readingProgress.furthestCfi })
      .from(readingProgress)
      .where(eq(readingProgress.membershipId, membership.id));
    if (!isRevealedAt(cfiRange, progress?.furthestCfi ?? null)) {
      throw new ApiError(409, "BEYOND_PROGRESS", "아직 읽지 않은 위치에는 메모를 남길 수 없어요.");
    }

    const [row] = await tx
      .insert(highlights)
      .values({
        groupId: group.id,
        membershipId: membership.id,
        cfiRange,
        chapterHref,
        selectedText: [...selectedText].slice(0, SELECTED_TEXT_MAX).join(""),
        note,
      })
      .returning({ id: highlights.id });
    const [created] = await selectHighlights(tx).where(eq(highlights.id, row.id));
    return toView(created, membership.id);
  });
}

// 수정·삭제 공통 확인: 비멤버 404 → 이 모임의 메모가 아니면 404 → 작성자가 아니거나 익명이면 403 → 완독이면 409.
async function loadOwnHighlight(tx: DbOrTx, userId: string, rawCode: unknown, highlightId: unknown) {
  const { group, membership } = await loadMember(tx, rawCode, userId, "share");
  if (typeof highlightId !== "string" || !/^[0-9a-f-]{36}$/i.test(highlightId)) throw highlightNotFound();
  const [h] = await tx
    .select({ id: highlights.id, membershipId: highlights.membershipId })
    .from(highlights)
    .where(and(eq(highlights.id, highlightId), eq(highlights.groupId, group.id)));
  if (!h) throw highlightNotFound();
  if (h.membershipId === null) {
    throw new ApiError(403, "ANONYMOUS_HIGHLIGHT", "나간 멤버의 메모는 고치거나 지울 수 없어요.");
  }
  if (h.membershipId !== membership.id) throw new ApiError(403, "NOT_AUTHOR", "내가 쓴 메모만 고치거나 지울 수 있어요.");
  if (group.status === "FINISHED") throw new ApiError(409, "GROUP_FINISHED", "완독한 모임의 메모는 고치거나 지울 수 없어요.");
  return { membership, highlightId: h.id };
}

export async function updateHighlight(
  db: Db,
  userId: string,
  rawCode: unknown,
  highlightId: unknown,
  body: Record<string, unknown>
): Promise<HighlightView> {
  return db.transaction(async (tx) => {
    const { membership, highlightId: id } = await loadOwnHighlight(tx, userId, rawCode, highlightId);
    if (!("note" in body)) throw new ApiError(400, "NOTHING_TO_UPDATE", "바꿀 내용이 없어요.");
    const note = checkNote(body.note);
    await tx.update(highlights).set({ note, updatedAt: new Date() }).where(eq(highlights.id, id));
    const [row] = await selectHighlights(tx).where(eq(highlights.id, id));
    return toView(row, membership.id);
  });
}

export async function deleteHighlight(db: Db, userId: string, rawCode: unknown, highlightId: unknown): Promise<void> {
  await db.transaction(async (tx) => {
    const { highlightId: id } = await loadOwnHighlight(tx, userId, rawCode, highlightId);
    await tx.delete(highlights).where(eq(highlights.id, id));
  });
}

export async function openBookFile(db: DbOrTx, storage: BookStorage, userId: string, rawCode: unknown, kind: "book" | "cover") {
  const { group } = await loadMember(db, rawCode, userId);
  const [book] = await db.select().from(books).where(eq(books.id, group.bookId));
  const relPath = kind === "book" ? book.filePath : book.coverPath;
  const notFound = new ApiError(404, "FILE_NOT_FOUND", kind === "book" ? "책 파일을 찾을 수 없어요." : "표지가 없어요.");
  if (!relPath) throw notFound;
  const file = await storage.open(relPath);
  if (!file) throw notFound;
  const ext = relPath.split(".").pop()!;
  const contentType =
    kind === "book"
      ? "application/epub+zip"
      : ({ jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" } as Record<string, string>)[ext] ??
        "application/octet-stream";
  return { ...file, contentType };
}
