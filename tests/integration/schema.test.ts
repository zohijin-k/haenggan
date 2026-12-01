// 마이그레이션이 설계(docs/design.md 3절)대로 제약을 만들었는지 DB에 직접 확인한다.
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, pgConstraint, pgErrorCode } from "@/server/db/client";
import { books, groups, highlights, memberships, readingProgress, users } from "@/server/db/schema";
import { MEMBER_PALETTE } from "@/lib/palette";

async function fixture() {
  const db = getDb();
  const [host, guest] = await db
    .insert(users)
    .values([
      { email: "host@example.com", passwordHash: "x" },
      { email: "guest@example.com", passwordHash: "x" },
    ])
    .returning();
  const [book] = await db
    .insert(books)
    .values({ title: "봄·봄", filePath: "b.epub", sizeBytes: 1, spineCount: 3, uploadedBy: host.id })
    .returning();
  const [group] = await db
    .insert(groups)
    .values({ inviteCode: "ABC234", name: "모임", bookId: book.id, hostId: host.id })
    .returning();
  const [hostM] = await db
    .insert(memberships)
    .values({ groupId: group.id, userId: host.id, nickname: "방장", color: MEMBER_PALETTE[0].hex, role: "HOST" })
    .returning();
  return { db, host, guest, group, hostM };
}

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return { code: pgErrorCode(e), constraint: pgConstraint(e) };
  }
  throw new Error("오류가 나야 하는데 성공했어요");
}

describe("DB 제약", () => {
  it("같은 모임에서 색이 겹치면 거절한다", async () => {
    const { db, guest, group } = await fixture();
    const err = await errorOf(
      db.insert(memberships).values({
        groupId: group.id,
        userId: guest.id,
        nickname: "손님",
        color: MEMBER_PALETTE[0].hex,
        role: "MEMBER",
      })
    );
    expect(err).toEqual({ code: "23505", constraint: "memberships_group_color_uq" });
  });

  it("같은 모임에서 닉네임이 겹치면 거절한다", async () => {
    const { db, guest, group } = await fixture();
    const err = await errorOf(
      db.insert(memberships).values({
        groupId: group.id,
        userId: guest.id,
        nickname: "방장",
        color: MEMBER_PALETTE[1].hex,
        role: "MEMBER",
      })
    );
    expect(err).toEqual({ code: "23505", constraint: "memberships_group_nickname_uq" });
  });

  it("팔레트 밖의 색은 거절한다", async () => {
    const { db, guest, group } = await fixture();
    const err = await errorOf(
      db.insert(memberships).values({ groupId: group.id, userId: guest.id, nickname: "손님", color: "#000000", role: "MEMBER" })
    );
    expect(err).toEqual({ code: "23514", constraint: "memberships_color_palette_ck" });
  });

  it("멤버십을 지우면 진행 위치는 지워지고 밑줄은 작성자 NULL로 남는다", async () => {
    const { db, group, hostM } = await fixture();
    await db.insert(readingProgress).values({ membershipId: hostM.id });
    const [h] = await db
      .insert(highlights)
      .values({ groupId: group.id, membershipId: hostM.id, cfiRange: "epubcfi(/6/4!/4/2,/1:0,/1:5)", selectedText: "봄" })
      .returning();

    await db.delete(memberships).where(eq(memberships.id, hostM.id));

    const [after] = await db.select().from(highlights).where(eq(highlights.id, h.id));
    expect(after.membershipId).toBeNull();
    const progress = await db.select().from(readingProgress).where(eq(readingProgress.membershipId, hostM.id));
    expect(progress).toEqual([]);
  });

  it("진행률은 0~1 밖이면 거절한다", async () => {
    const { db, hostM } = await fixture();
    const err = await errorOf(db.insert(readingProgress).values({ membershipId: hostM.id, percentage: 1.5 }));
    expect(err).toEqual({ code: "23514", constraint: "reading_progress_pct_ck" });
    const err2 = await errorOf(db.insert(readingProgress).values({ membershipId: hostM.id, percentage: -0.1 }));
    expect(err2).toEqual({ code: "23514", constraint: "reading_progress_pct_ck" });
  });

  it("새 계정의 메모 글씨체 기본값은 gaegu", async () => {
    const { db, host } = await fixture();
    const [row] = await db.execute<{ note_font: string }>(sql`select note_font from users where id = ${host.id}`).then((r) => r.rows);
    expect(row.note_font).toBe("gaegu");
  });
});
