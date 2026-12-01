import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import AuthShell from "@/components/AuthShell";
import { currentUser } from "@/server/auth/current";
import { safeNextPath } from "@/lib/safeNext";

export const dynamic = "force-dynamic";
export const metadata = { title: "로그인 · 행간" };

export default async function LoginPage({ searchParams }: { searchParams: { next?: string } }) {
  const next = safeNextPath(searchParams.next);
  if (await currentUser()) redirect(next);
  return (
    <AuthShell>
      <AuthForm mode="login" next={next} />
    </AuthShell>
  );
}
