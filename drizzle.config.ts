import { defineConfig } from "drizzle-kit";

// 마이그레이션 SQL 생성 전용 설정(`npm run db:generate`). DB 연결은 필요 없다.
export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema.ts",
  out: "./drizzle",
});
