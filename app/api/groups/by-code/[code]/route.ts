import { getDb } from "@/server/db/client";
import { handle, json } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { previewByCode } from "@/server/services/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 참가 화면 미리보기. 로그인만 하면 코드로 볼 수 있다. 잘못된 코드는 404.
export const GET = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ group: await previewByCode(db, user.id, params.code) });
});
