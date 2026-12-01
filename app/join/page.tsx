import { redirect } from "next/navigation";
import BackLink from "@/components/BackLink";
import JoinCodeForm from "@/components/JoinCodeForm";
import { currentUser } from "@/server/auth/current";

export const dynamic = "force-dynamic";
export const metadata = { title: "코드로 참가 · 행간" };

export default async function JoinByCodePage() {
  if (!(await currentUser())) redirect("/login?next=/join");
  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 py-8">
      <BackLink />
      <h1 className="mb-6 mt-2 text-2xl font-medium text-ink">코드로 참가</h1>
      <JoinCodeForm />
    </main>
  );
}
