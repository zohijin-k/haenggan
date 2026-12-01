import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { databaseUrl } from "../env";

// 마이그레이션을 한 번에 한 프로세스만 적용하게 하는 PostgreSQL advisory lock 번호(임의의 고정값).
// app 시작과 `npm run seed`가 빈 DB에서 동시에 돌아도 같은 CREATE를 두 번 하지 않는다.
const MIGRATION_LOCK_KEY = 482_163_001;

// drizzle/ 아래의 SQL 마이그레이션을 순서대로 적용한다. 이미 적용된 것은 건너뛴다.
// 서버 시작 때(instrumentation.ts), 시드 때, 통합 테스트 준비 때 호출한다.
export async function runMigrations(): Promise<void> {
  const migrationsFolder = process.env.MIGRATIONS_DIR?.trim() || path.join(process.cwd(), "drizzle");
  // advisory lock은 연결 단위라 잠금과 마이그레이션을 같은 연결 하나에서 한다.
  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    try {
      await migrate(drizzle(client), { migrationsFolder });
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
    }
  } finally {
    client.release();
    await pool.end();
  }
}
