import { redirect } from "next/navigation";
import BackLink from "@/components/BackLink";
import CreateGroupForm from "@/components/CreateGroupForm";
import { currentUser } from "@/server/auth/current";

export const dynamic = "force-dynamic";
export const metadata = { title: "새 모임 · 행간" };

export default async function NewGroupPage() {
  if (!(await currentUser())) redirect("/login?next=/new");
  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 py-8">
      <BackLink />
      <h1 className="mb-6 mt-2 text-2xl font-medium text-ink">새 모임 만들기</h1>
      <CreateGroupForm />
    </main>
  );
}
