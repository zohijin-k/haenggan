import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl } from "../env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
// 트랜잭션 콜백이 받는 객체. 서비스 함수는 Db와 Tx 어느 쪽이든 받을 수 있게 이 타입을 쓴다.
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

// 개발 서버의 핫 리로드마다 풀이 새로 생기지 않도록 전역에 하나만 둔다.
const globalForDb = globalThis as unknown as { __haengganPool?: Pool; __haengganDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__haengganDb) {
    const pool = new Pool({ connectionString: databaseUrl(), max: 10 });
    globalForDb.__haengganPool = pool;
    globalForDb.__haengganDb = drizzle(pool, { schema });
  }
  return globalForDb.__haengganDb;
}

export async function closeDb(): Promise<void> {
  const pool = globalForDb.__haengganPool;
  globalForDb.__haengganPool = undefined;
  globalForDb.__haengganDb = undefined;
  if (pool) await pool.end();
}

// PostgreSQL 오류 코드 (https://www.postgresql.org/docs/current/errcodes-appendix.html)
export const PG_UNIQUE_VIOLATION = "23505";

export function pgErrorCode(err: unknown): string | undefined {
  // drizzle은 pg 오류를 cause에 감싸서 던진다.
  for (let e: unknown = err, depth = 0; e && depth < 4; depth++) {
    if (typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string") {
      return (e as { code: string }).code;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function pgConstraint(err: unknown): string | undefined {
  for (let e: unknown = err, depth = 0; e && depth < 4; depth++) {
    if (typeof e === "object" && "constraint" in e) {
      const c = (e as { constraint?: unknown }).constraint;
      if (typeof c === "string") return c;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
