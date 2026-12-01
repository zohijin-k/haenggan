// 계정: 회원가입·로그인·글씨체 설정. 규칙은 docs/design.md 10·11절.
import { eq } from "drizzle-orm";
import { PG_UNIQUE_VIOLATION, pgErrorCode, type DbOrTx } from "../db/client";
import { users } from "../db/schema";
import { ApiError } from "../http";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../auth/password";
import { deleteExpiredSessions, type SessionUser } from "../auth/session";
import { isNoteFont } from "../../lib/noteFonts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_CHARS = 8;
const PASSWORD_MAX_BYTES = 72; // bcrypt는 72바이트 뒤를 무시한다

const sessionUserColumns = { id: users.id, email: users.email, noteFont: users.noteFont };

export function normalizeEmail(raw: unknown): string {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!email) throw new ApiError(400, "EMAIL_REQUIRED", "이메일을 입력해 주세요.");
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    throw new ApiError(400, "EMAIL_INVALID", "이메일 형식이 올바르지 않아요.");
  }
  return email;
}

export function validateNewPassword(raw: unknown): string {
  const password = typeof raw === "string" ? raw : "";
  if ([...password].length < PASSWORD_MIN_CHARS) {
    throw new ApiError(400, "PASSWORD_TOO_SHORT", `비밀번호는 ${PASSWORD_MIN_CHARS}자 이상이어야 해요.`);
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    throw new ApiError(400, "PASSWORD_TOO_LONG", "비밀번호가 너무 길어요(영문 기준 72자 이하).");
  }
  return password;
}

export async function signup(db: DbOrTx, body: Record<string, unknown>): Promise<SessionUser> {
  const email = normalizeEmail(body.email);
  const password = validateNewPassword(body.password);
  const passwordHash = await hashPassword(password);
  try {
    const [user] = await db.insert(users).values({ email, passwordHash }).returning(sessionUserColumns);
    return user;
  } catch (err) {
    // 동시에 같은 이메일로 가입해도 유일 제약이 하나만 통과시킨다.
    if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) {
      throw new ApiError(409, "EMAIL_TAKEN", "이미 가입한 이메일이에요.");
    }
    throw err;
  }
}

const invalidCredentials = () =>
  new ApiError(401, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 맞지 않아요.");

export async function login(db: DbOrTx, body: Record<string, unknown>): Promise<SessionUser> {
  const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!rawEmail || !password) {
    throw new ApiError(400, "CREDENTIALS_REQUIRED", "이메일과 비밀번호를 입력해 주세요.");
  }
  const [row] = await db
    .select({ ...sessionUserColumns, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, rawEmail))
    .limit(1);
  if (!row) {
    await burnPasswordCheck(password);
    throw invalidCredentials();
  }
  if (!(await verifyPassword(password, row.passwordHash))) throw invalidCredentials();
  await deleteExpiredSessions(db, row.id);
  return { id: row.id, email: row.email, noteFont: row.noteFont };
}

// 본인 설정만 바꾼다. 대상 사용자는 세션에서 오며, 요청 본문의 다른 키(userId 등)는 보지 않는다.
export async function updateNoteFont(db: DbOrTx, userId: string, raw: unknown): Promise<SessionUser> {
  if (!isNoteFont(raw)) throw new ApiError(400, "NOTE_FONT_INVALID", "고를 수 없는 글씨체예요.");
  const [user] = await db.update(users).set({ noteFont: raw }).where(eq(users.id, userId)).returning(sessionUserColumns);
  return user;
}
