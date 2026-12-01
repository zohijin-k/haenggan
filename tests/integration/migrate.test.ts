// app 시작과 `npm run seed`가 빈 DB에서 동시에 마이그레이션을 적용해도 실패하지 않는지(advisory lock).
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";

describe("마이그레이션", () => {
  it("빈 DB에서 여러 프로세스가 동시에 적용해도 한 번만 적용된다", async () => {
    const db = getDb();
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`create schema public`);

    await expect(Promise.all([runMigrations(), runMigrations(), runMigrations()])).resolves.toBeDefined();

    const applied = await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    const files = (await import("node:fs")).readdirSync("drizzle").filter((f) => f.endsWith(".sql"));
    expect(applied.rows[0]).toEqual({ n: files.length });
  });
});
