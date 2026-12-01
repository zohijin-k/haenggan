import Link from "next/link";

export default function BackLink({ href = "/library", label = "내 서재" }: { href?: string; label?: string }) {
  return (
    <Link href={href} className="-ml-2 inline-flex h-11 items-center px-2 text-[15px] text-ink/70 hover:text-ink">
      ← {label}
    </Link>
  );
}
