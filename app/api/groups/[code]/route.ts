import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { getStorage } from "@/server/storage";
import { deleteGroup, getGroupState, renameGroup } from "@/server/services/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ group: await getGroupState(db, user.id, params.code) });
});

// 모임 이름 바꾸기 {name, version}. 방장, 완독 전.
export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ group: await renameGroup(db, user.id, params.code, await readJson(request)) });
});

// 모임 삭제. 방장, 모집 중, 메모 0개일 때만.
export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  await deleteGroup(db, getStorage(), user.id, params.code);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
