import { getDb } from "@/server/db/client";
import { handle } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { getStorage } from "@/server/storage";
import { openBookFile } from "@/server/services/reading";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: { code: string } };

// 멤버만 받을 수 있다. 공개 URL이 없고, 브라우저 캐시도 그 사람에게만 남긴다(private).
export const GET = handle(async (request: Request, { params }: Ctx) => {
  const db = getDb();
  const user = await requireUser(db, request);
  const file = await openBookFile(db, getStorage(), user.id, params.code, "cover");
  return new Response(file.stream, {
    headers: {
      "content-type": file.contentType,
      "content-length": String(file.size),
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
});
