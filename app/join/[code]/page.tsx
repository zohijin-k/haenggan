import { redirect } from "next/navigation";
import BackLink from "@/components/BackLink";
import JoinForm from "@/components/JoinForm";
import StatusBadge from "@/components/StatusBadge";
import { currentUser } from "@/server/auth/current";
import { getDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { previewByCode } from "@/server/services/groups";
import type { JoinPreview } from "@/lib/apiTypes";

export const dynamic = "force-dynamic";
export const metadata = { title: "모임 참가 · 행간" };

// 초대 링크 /join/{코드}. 로그인 전이면 미들웨어가 ?next=로 이 주소를 들고 로그인 화면에 보낸다.
export default async function JoinPage({ params }: { params: { code: string } }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/join/${params.code}`)}`);

  let preview: JoinPreview | null = null;
  try {
    preview = await previewByCode(getDb(), user.id, params.code);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
  if (preview?.isMember) redirect(`/session/${preview.code}`);

  const blocked = !preview
    ? "모임을 찾을 수 없어요. 초대 코드를 다시 확인해 주세요."
    : preview.status === "FINISHED"
      ? "완독한 모임에는 참가할 수 없어요."
      : preview.memberCount >= preview.capacity
        ? `모임 인원이 가득 찼어요(${preview.memberCount}/${preview.capacity}).`
        : null;

  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 py-8">
      <BackLink />
      {preview && (
        <header className="mb-6 mt-2">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-medium text-ink">{preview.name}</h1>
            <StatusBadge status={preview.status} />
          </div>
          <p className="mt-1 text-base text-ink/80">
            {preview.bookTitle}
            {preview.bookAuthor ? ` · ${preview.bookAuthor}` : ""} · {preview.memberCount}/{preview.capacity}명
          </p>
        </header>
      )}
      {blocked ? (
        <p role="alert" className="mt-6 text-base text-ink">
          {blocked}
        </p>
      ) : (
        <JoinForm code={preview!.code} takenColors={preview!.takenColors} />
      )}
    </main>
  );
}
