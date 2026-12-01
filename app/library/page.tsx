import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import NoteFontSetting from "@/components/NoteFontSetting";
import { currentUser } from "@/server/auth/current";

export const dynamic = "force-dynamic";
export const metadata = { title: "내 서재 · 행간" };

export default async function LibraryPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/library");

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-10">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-medium text-ink">내 서재</h1>
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-[15px] text-ink/70">{user.email}</span>
          <LogoutButton />
        </div>
      </header>

      <section className="mb-12">
        <p className="text-base text-ink/80">아직 함께 읽는 모임이 없어요.</p>
      </section>

      <section>
        <h2 className="mb-1 text-lg font-medium text-ink">메모 글씨체</h2>
        <p className="mb-4 text-[15px] text-ink/70">모든 모임에서 내 메모가 이 글씨체로 보여요.</p>
        <NoteFontSetting initial={user.noteFont} />
      </section>
    </main>
  );
}
