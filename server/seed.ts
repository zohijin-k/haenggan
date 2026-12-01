// 예시 데이터를 만드는 로직. 실행은 scripts/seed.ts(npm run seed), 설명도 그 파일에 있다.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { books, groups, users } from "./db/schema";
import { hashPassword } from "./auth/password";
import { normalizeEmail, validateNewPassword } from "./services/auth";
import { changeStatus, createGroup } from "./services/groups";
import { joinGroup } from "./services/members";
import { createHighlight, updateProgress } from "./services/reading";
import { fileStorage } from "./storage";
import { MEMBER_PALETTE } from "../lib/palette";

export const SEED_GROUP_NAME = "봄·봄 함께 읽기 (예시)";
const EPUB_PATH = process.env.SEED_EPUB ?? path.join(process.cwd(), "seed", "bombom.epub");

// .env에 SEED_* 값이 없을 때 쓰는 이메일. 비밀번호는 무작위로 만들어 실행 결과에만 보여 준다.
const DEFAULT_EMAILS = { HOST: "host@haenggan.test", MEMBER: "member@haenggan.test" } as const;

export type SeedAccount = { label: string; email: string; password: string | null };

function envValue(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

// 계정을 만들거나 찾는다. 비밀번호가 .env에 있으면 그 값으로 맞추고, 없으면
// 새 계정일 때만 무작위로 만든다(이미 있는 계정의 비밀번호는 바꾸지 않는다). password는 이번에 만든 값일 때만 채운다.
async function ensureUser(db: Db, role: "HOST" | "MEMBER", label: string): Promise<{ id: string; account: SeedAccount }> {
  const email = normalizeEmail(envValue(`SEED_${role}_EMAIL`) ?? DEFAULT_EMAILS[role]);
  const given = envValue(`SEED_${role}_PASSWORD`);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) {
    if (given !== undefined) {
      const passwordHash = await hashPassword(validateNewPassword(given));
      await db.update(users).set({ passwordHash }).where(eq(users.id, existing.id));
      console.log(`  ${label} ${email}: 이미 있음(비밀번호를 .env 값으로 맞춤)`);
    } else {
      console.log(`  ${label} ${email}: 이미 있음(비밀번호는 처음 만들 때 출력한 값 그대로)`);
    }
    return { id: existing.id, account: { label, email, password: null } };
  }
  const password = given ?? randomBytes(8).toString("hex");
  const passwordHash = await hashPassword(validateNewPassword(password));
  const [created] = await db.insert(users).values({ email, passwordHash }).returning({ id: users.id });
  console.log(`  ${label} ${email}: 만듦`);
  return { id: created.id, account: { label, email, password: given === undefined ? password : null } };
}

function printGenerated(accounts: SeedAccount[]): void {
  const generated = accounts.filter((a) => a.password !== null);
  if (!generated.length) return;
  console.log("[행간 시드] .env에 SEED_* 비밀번호가 없어 무작위로 만들었어요. 이 출력에만 나오니 적어 두세요.");
  for (const a of generated) console.log(`  ${a.label}  이메일 ${a.email}  비밀번호 ${a.password}`);
}

// 구간 k의 n번째 문단 글자. 「봄·봄」 EPUB 구조: spine k번째 항목 → /6/2k, 본문 /4/2(section), n번째 p → /(2+2n), 글자는 /1.
async function paragraph(epub: Uint8Array, section: number, n: number): Promise<string> {
  const zip = await JSZip.loadAsync(epub);
  const xhtml = await zip.file(`OEBPS/sec${String(section).padStart(2, "0")}.xhtml`)!.async("string");
  const ps = Array.from(xhtml.matchAll(/<p>([\s\S]*?)<\/p>/g), (m) =>
    m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
  );
  return ps[n - 1];
}
const rangeCfi = (section: number, n: number, from: number, to: number) =>
  `epubcfi(/6/${2 * section}!/4/2/${2 + 2 * n},/1:${from},/1:${to})`;
const pointCfi = (section: number, n: number) => `epubcfi(/6/${2 * section}!/4/2/${2 + 2 * n}/1:0)`;

// 예시 모임을 지운다(멤버십·진행 위치·밑줄은 CASCADE, 책 행과 파일도 지움). 진행 위치는 앞으로만 가서
// 시연·확인 뒤에 처음 상태로 돌리려면 다시 만들어야 한다. 계정은 남긴다.
async function removeDemoGroup(db: Db, hostId: string): Promise<void> {
  const rows = await db
    .select({ groupId: groups.id, bookId: books.id, filePath: books.filePath, coverPath: books.coverPath })
    .from(groups)
    .innerJoin(books, eq(books.id, groups.bookId))
    .where(and(eq(groups.hostId, hostId), eq(groups.name, SEED_GROUP_NAME)));
  const storage = fileStorage();
  for (const r of rows) {
    await db.transaction(async (tx) => {
      await tx.delete(groups).where(eq(groups.id, r.groupId));
      await tx.delete(books).where(eq(books.id, r.bookId));
    });
    for (const f of [r.filePath, r.coverPath]) if (f) await storage.remove(f).catch(() => undefined);
  }
  if (rows.length) console.log("[행간 시드] 예시 모임을 지웠어요(--reset).");
}

export async function seed(
  db: Db,
  { reset = false }: { reset?: boolean } = {}
): Promise<{ code: string; created: boolean; accounts: SeedAccount[] }> {
  console.log("[행간 시드] 계정");
  const { id: hostId, account: hostAccount } = await ensureUser(db, "HOST", "방장");
  const { id: memberId, account: memberAccount } = await ensureUser(db, "MEMBER", "멤버");
  const accounts = [hostAccount, memberAccount];
  // 뒤에서 실패해도 이번에 만든 비밀번호는 보여 준다(다시 실행하면 이미 있는 계정의 비밀번호는 바꾸지 않으므로).
  try {
    return { ...(await seedGroup(db, hostId, memberId, reset)), accounts };
  } finally {
    printGenerated(accounts);
  }
}

async function seedGroup(db: Db, hostId: string, memberId: string, reset: boolean): Promise<{ code: string; created: boolean }> {
  if (reset) await removeDemoGroup(db, hostId);

  const [existing] = await db
    .select({ code: groups.inviteCode })
    .from(groups)
    .where(and(eq(groups.hostId, hostId), eq(groups.name, SEED_GROUP_NAME)));
  if (existing) {
    console.log(`[행간 시드] 예시 모임이 이미 있어요(초대 코드 ${existing.code}). 새로 만들지 않았어요. 처음 상태로 되돌리려면 npm run seed -- --reset`);
    return { code: existing.code, created: false };
  }

  console.log("[행간 시드] 예시 모임");
  const epub = new Uint8Array(readFileSync(EPUB_PATH));
  const { code } = await createGroup(db, fileStorage(), hostId, {
    file: epub,
    name: SEED_GROUP_NAME,
    nickname: "점순",
    color: MEMBER_PALETTE[0].hex,
  });
  await joinGroup(db, memberId, code, { nickname: "덕돌", color: MEMBER_PALETTE[2].hex });
  await changeStatus(db, hostId, code, { to: "READING", version: 0 });

  // 방장: 구간 1까지 읽고 구간 1에 메모
  await updateProgress(db, hostId, code, { cfi: pointCfi(1, 5), percentage: 0.08 });
  const hostText = (await paragraph(epub, 1, 2)).slice(0, 14);
  await createHighlight(db, hostId, code, {
    cfiRange: rangeCfi(1, 2, 0, 14),
    selectedText: hostText,
    note: "첫 장면부터 장인님 말버릇이 웃기다.",
    chapterHref: "sec01.xhtml",
  });

  // 멤버: 구간 3까지 읽고 구간 3에 메모
  await updateProgress(db, memberId, code, { cfi: pointCfi(3, 5), percentage: 0.5 });
  const memberText = (await paragraph(epub, 3, 1)).slice(0, 12);
  await createHighlight(db, memberId, code, {
    cfiRange: rangeCfi(3, 1, 0, 12),
    selectedText: memberText,
    note: "여기서부터 점순이가 달라 보인다.",
    chapterHref: "sec03.xhtml",
  });

  console.log(`  모임 "${SEED_GROUP_NAME}" 초대 코드 ${code}, 읽는 중`);
  console.log(`  방장 메모: 구간 1 "${hostText}"  /  멤버 메모: 구간 3 "${memberText}"`);
  console.log("[행간 시드] 방장으로 로그인하면 구간 3 메모가 보이지 않고, 목차에서 구간 3으로 가면 나타나요.");
  return { code, created: true };
}
