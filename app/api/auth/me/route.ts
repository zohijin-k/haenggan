import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { updateNoteFont } from "@/server/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (request: Request) => {
  const user = await requireUser(getDb(), request);
  return json({ user });
});

// 본인 계정 설정 변경. 지금은 메모 글씨체만 바꿀 수 있다.
export const PATCH = handle(async (request: Request) => {
  const db = getDb();
  const me = await requireUser(db, request);
  const body = await readJson(request);
  const user = await updateNoteFont(db, me.id, body.noteFont);
  return json({ user });
});
