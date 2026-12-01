import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "./client";

// drizzle/ 아래의 SQL 마이그레이션을 순서대로 적용한다. 이미 적용된 것은 건너뛴다.
// 서버 시작 때(instrumentation.ts)와 통합 테스트 준비 때 호출한다.
export async function runMigrations(): Promise<void> {
  const migrationsFolder = process.env.MIGRATIONS_DIR?.trim() || path.join(process.cwd(), "drizzle");
  await migrate(getDb(), { migrationsFolder });
}
