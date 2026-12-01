import { getDb } from "@/server/db/client";
import { ApiError, handle, json } from "@/server/http";
import { requireUser } from "@/server/auth/session";
import { MAX_EPUB_BYTES } from "@/server/epub";
import { getStorage } from "@/server/storage";
import { createGroup, listMyGroups } from "@/server/services/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (request: Request) => {
  const db = getDb();
  const user = await requireUser(db, request);
  return json({ groups: await listMyGroups(db, user.id) });
});

const tooLarge = () => new ApiError(413, "EPUB_TOO_LARGE", `EPUB은 ${MAX_EPUB_BYTES / 1024 / 1024}MB까지 올릴 수 있어요.`);

// multipart/form-data: epub(파일), name, nickname, color
export const POST = handle(async (request: Request) => {
  const db = getDb();
  const user = await requireUser(db, request);
  // 본문을 다 읽기 전에 크기부터 거른다(양식 필드 몫으로 1MB 여유).
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EPUB_BYTES + 1024 * 1024) throw tooLarge();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "FORM_INVALID", "요청 형식이 올바르지 않아요.");
  }
  const file = form.get("epub");
  if (!(file instanceof File) || file.size === 0) throw new ApiError(400, "EPUB_REQUIRED", "EPUB 파일을 골라 주세요.");
  if (file.size > MAX_EPUB_BYTES) throw tooLarge();

  const result = await createGroup(db, getStorage(), user.id, {
    file: new Uint8Array(await file.arrayBuffer()),
    name: form.get("name"),
    nickname: form.get("nickname"),
    color: form.get("color"),
  });
  return json(result, { status: 201 });
});
