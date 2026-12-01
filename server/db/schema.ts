// 행간 DB 스키마. docs/design.md 3절과 1:1로 맞춘다.
// 바꾼 뒤에는 `npm run db:generate`로 drizzle/ 아래에 마이그레이션 SQL을 만들어 함께 커밋한다.
import { sql } from "drizzle-orm";
import {
  char,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { MEMBER_PALETTE } from "../../lib/palette";
import { DEFAULT_NOTE_FONT } from "../../lib/noteFonts";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const groupStatus = pgEnum("group_status", ["RECRUITING", "READING", "FINISHED"]);
export const memberRole = pgEnum("member_role", ["HOST", "MEMBER"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // 앞뒤 공백을 지우고 소문자로 바꿔 저장한다(server/services/auth.ts).
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  // 허용 값은 lib/noteFonts.ts의 목록 한 곳에서 관리한다. 글꼴을 늘릴 때 마이그레이션이
  // 필요 없도록 DB에는 CHECK를 두지 않고 API에서 목록으로 검증한다.
  noteFont: text("note_font").notNull().default(DEFAULT_NOTE_FONT),
  createdAt: createdAt(),
});

export const authSessions = pgTable(
  "auth_sessions",
  {
    // 쿠키에 담긴 무작위 토큰의 sha256(hex). 토큰 원문은 저장하지 않는다.
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)]
);

export const books = pgTable("books", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  author: text("author"),
  // UPLOAD_DIR 기준 상대 경로
  filePath: text("file_path").notNull(),
  coverPath: text("cover_path"),
  sizeBytes: integer("size_bytes").notNull(),
  spineCount: integer("spine_count").notNull(),
  uploadedBy: uuid("uploaded_by")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  inviteCode: char("invite_code", { length: 6 }).notNull().unique(),
  name: text("name").notNull(),
  bookId: uuid("book_id")
    .notNull()
    .unique()
    .references(() => books.id),
  hostId: uuid("host_id")
    .notNull()
    .references(() => users.id),
  status: groupStatus("status").notNull().default("RECRUITING"),
  // 낙관적 잠금. 상태 전이·이름 수정 때 1씩 올린다.
  version: integer("version").notNull().default(0),
  createdAt: createdAt(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

const paletteSql = sql.raw(MEMBER_PALETTE.map((c) => `'${c.hex}'`).join(", "));

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    nickname: text("nickname").notNull(),
    color: text("color").notNull(),
    role: memberRole("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // 나가기는 행을 실제로 지우므로(docs/design.md 6절) 일반 UNIQUE로 충분하다.
    unique("memberships_group_user_uq").on(t.groupId, t.userId),
    unique("memberships_group_color_uq").on(t.groupId, t.color),
    unique("memberships_group_nickname_uq").on(t.groupId, t.nickname),
    check("memberships_color_palette_ck", sql`${t.color} in (${paletteSql})`),
  ]
);

export const highlights = pgTable(
  "highlights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    // 작성자가 모임을 나가면 NULL이 되어 익명 밑줄로 남는다.
    membershipId: uuid("membership_id").references(() => memberships.id, { onDelete: "set null" }),
    cfiRange: text("cfi_range").notNull(),
    chapterHref: text("chapter_href"),
    selectedText: text("selected_text").notNull(),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("highlights_group_idx").on(t.groupId),
    index("highlights_membership_idx").on(t.membershipId),
    check("highlights_selected_text_len_ck", sql`char_length(${t.selectedText}) between 1 and 2000`),
    check("highlights_note_len_ck", sql`${t.note} is null or char_length(${t.note}) <= 1000`),
  ]
);

export const readingProgress = pgTable(
  "reading_progress",
  {
    membershipId: uuid("membership_id")
      .primaryKey()
      .references(() => memberships.id, { onDelete: "cascade" }),
    // null이면 아직 아무것도 읽지 않은 상태
    furthestCfi: text("furthest_cfi"),
    percentage: numeric("percentage", { precision: 5, scale: 4, mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("reading_progress_pct_ck", sql`${t.percentage} between 0 and 1`)]
);

export type User = typeof users.$inferSelect;
export type Group = typeof groups.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Highlight = typeof highlights.$inferSelect;
