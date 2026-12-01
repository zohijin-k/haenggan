// 통합 테스트 공통 준비. 실제 PostgreSQL(compose의 db-test)에 붙는다.
//   docker compose --profile test up -d --wait db-test
//   npm run test:int
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach } from "vitest";

const url =
  process.env.TEST_DATABASE_URL ?? "postgres://haenggan_test:haenggan_test@127.0.0.1:54329/haenggan_test";

// 스키마를 통째로 지우므로, 로컬의 테스트 DB가 아니면 아예 시작하지 않는다.
const parsed = new URL(url);
if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || !parsed.pathname.includes("test")) {
  throw new Error(`통합 테스트는 로컬 테스트 DB에서만 돌아요: ${parsed.hostname}${parsed.pathname}`);
}

process.env.DATABASE_URL = url;
process.env.SESSION_SECRET = "integration-test-secret-0123456789abcdef";
process.env.COOKIE_SECURE = "false";
process.env.BCRYPT_COST = "4";
// 업로드 파일은 테스트마다 임시 디렉터리에 쓴다.
const { mkdtempSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const pathMod = await import("node:path");
process.env.UPLOAD_DIR = mkdtempSync(pathMod.join(tmpdir(), "haenggan-uploads-"));

const { getDb, closeDb } = await import("@/server/db/client");
const { runMigrations } = await import("@/server/db/migrate");

beforeAll(async () => {
  const db = getDb();
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`create schema public`);
  await runMigrations();
});

const { resetRateLimits } = await import("@/server/rateLimit");

beforeEach(async () => {
  resetRateLimits();
  await getDb().execute(
    sql`truncate users, auth_sessions, books, groups, memberships, highlights, reading_progress restart identity cascade`
  );
});

afterAll(async () => {
  await closeDb();
});
