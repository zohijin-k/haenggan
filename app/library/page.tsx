import Link from "next/link";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import NoteFontSetting from "@/components/NoteFontSetting";
import { STATUS_LABEL } from "@/lib/rules";
import { currentUser } from "@/server/auth/current";
import { getDb } from "@/server/db/client";
import { listMyGroups } from "@/server/services/groups";

export const dynamic = "force-dynamic";
export const metadata = { title: "내 서재 · 행간" };

export default async function LibraryPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/library");
  const groups = await listMyGroups(getDb(), user.id);

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-medium text-ink">내 서재</h1>
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-[15px] text-ink/70">{user.email}</span>
          <LogoutButton />
        </div>
      </header>

      <div className="mb-6 flex gap-2">
        <Link href="/new" className="flex h-12 flex-1 items-center justify-center rounded-xl bg-ink text-base font-medium text-paper">
          새 모임 만들기
        </Link>
        <Link href="/join" className="flex h-12 flex-1 items-center justify-center rounded-xl border border-ink/20 text-base text-ink">
          코드로 참가
        </Link>
      </div>

      <section className="mb-12" aria-label="내 모임">
        {groups.length === 0 ? (
          <p className="text-base text-ink/80">아직 함께 읽는 모임이 없어요.</p>
        ) : (
          <ul className="divide-y divide-ink/10 border-y border-ink/10">
            {groups.map((g) => (
              <li key={g.code}>
                <Link
                  href={`/session/${g.code}`}
                  aria-label={`${g.name}, 책 ${g.bookTitle}, ${STATUS_LABEL[g.status]}, 내 진행 ${Math.round(g.myPercentage * 100)}%`}
                  className="flex items-center gap-4 py-4"
                >
                  <div className="h-16 w-11 shrink-0 overflow-hidden rounded-sm bg-ink/5">
                    {g.hasCover && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/groups/${g.code}/cover`} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium text-ink">{g.name}</p>
                    <p className="truncate text-[15px] text-ink/70">
                      {g.bookTitle}
                      {g.bookAuthor ? ` · ${g.bookAuthor}` : ""}
                    </p>
                    <p className="text-sm text-ink/70">
                      {STATUS_LABEL[g.status]} · {g.role === "HOST" ? "방장 · " : ""}
                      {g.memberCount}명 · 내 진행 {Math.round(g.myPercentage * 100)}%
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-medium text-ink">메모 글씨체</h2>
        <p className="mb-4 text-[15px] text-ink/70">모든 모임에서 내 메모가 이 글씨체로 보여요.</p>
        <NoteFontSetting initial={user.noteFont} />
      </section>
    </main>
  );
}
