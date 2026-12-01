import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { leaveGroup, updateMyMembership } from "@/server/services/members";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 내 닉네임·색 바꾸기 {nickname?, color?}
export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ membership: await updateMyMembership(db, user.id, params.code, await readJson(request)) });
});

// 나가기. 내 밑줄·메모는 이름 없는 회색으로 남는다.
export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json(await leaveGroup(db, user.id, params.code));
});
