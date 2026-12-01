import { runMigrations } from "./server/db/migrate";

// drizzle/의 마이그레이션을 적용하고, 실패하면 서버를 띄우지 않는다.
export async function applyMigrationsOnStart(): Promise<void> {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.RUN_MIGRATIONS === "false") return;
  try {
    await runMigrations();
    console.log("[행간] DB 마이그레이션 적용 완료");
  } catch (err) {
    console.error("[행간] DB 마이그레이션 실패. 서버를 멈춥니다.", err);
    process.exit(1);
  }
}
