import Link from "next/link";
import { redirect } from "next/navigation";
import ReadingRoom from "@/components/ReadingRoom";
import { currentUser } from "@/server/auth/current";
import { getDb } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { getGroupState } from "@/server/services/groups";
import type { GroupState } from "@/lib/apiTypes";

export const dynamic = "force-dynamic";
export const metadata = { title: "읽기 · 행간" };

export default async function SessionPage({ params }: { params: { code: string } }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/session/${params.code}`)}`);

  let state: GroupState | null = null;
  try {
    state = await getGroupState(getDb(), user.id, params.code);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }

  // 비멤버에게는 모임이 있는지조차 알려 주지 않는다(API와 같은 404 문구).
  if (!state) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4">
        <p className="text-base text-ink">모임을 찾을 수 없어요. 초대 링크로 참가했는지 확인해 주세요.</p>
        <Link href="/library" className="mt-4 inline-flex h-11 items-center text-base text-ink underline underline-offset-4">
          내 서재로
        </Link>
      </main>
    );
  }
  return <ReadingRoom initial={state} myNoteFont={user.noteFont} />;
}
