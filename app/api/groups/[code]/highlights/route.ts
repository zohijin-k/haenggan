import { getDb } from "@/server/db/client";
import { handle, json, readJson } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { createHighlight, listHighlights } from "@/server/services/reading";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 내 밑줄 전부 + 내 진행 위치 이하에서 끝나는 남의 밑줄만(서버에서 거름).
export const GET = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ highlights: await listHighlights(db, user.id, params.code) });
});

// 밑줄·메모 남기기 {cfiRange, selectedText, note?, chapterHref?}
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ highlight: await createHighlight(db, user.id, params.code, await readJson(request)) }, { status: 201 });
});
