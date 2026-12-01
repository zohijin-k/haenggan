"use client";

import Link from "next/link";
import { useState } from "react";
import { DEFAULT_AFTER_LOGIN } from "@/lib/safeNext";

type Props = { mode: "login" | "signup"; next: string };

const COPY = {
  login: { submit: "로그인", busy: "로그인 중…", switchText: "처음이에요?", switchLabel: "회원가입", switchPath: "/signup" },
  signup: { submit: "가입하기", busy: "가입 중…", switchText: "이미 계정이 있어요?", switchLabel: "로그인", switchPath: "/login" },
} as const;

export default function AuthForm({ mode, next }: Props) {
  const copy = COPY[mode];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 회원가입·로그인 사이를 오가도 돌아갈 곳(?next=)은 그대로 들고 간다.
  const switchHref =
    next === DEFAULT_AFTER_LOGIN ? copy.switchPath : `${copy.switchPath}?next=${encodeURIComponent(next)}`;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        // 서버 컴포넌트가 새 쿠키로 다시 그려지도록 전체 이동한다.
        window.location.assign(next);
        return;
      }
      const data = await res.json().catch(() => null);
      setError(data?.error?.message ?? "잠시 후 다시 시도해 주세요.");
    } catch {
      setError("서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {next.startsWith("/join/") && (
        <p className="text-base text-ink/80">초대받은 모임에 들어가려면 먼저 {copy.submit}해 주세요.</p>
      )}
      <div>
        <label htmlFor="email" className="mb-2 block text-[15px] text-ink/80">
          이메일
        </label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base text-ink focus:border-ink/50 focus:outline-none focus:ring-2 focus:ring-ink/10"
          required
        />
      </div>
      <div>
        <label htmlFor="password" className="mb-2 block text-[15px] text-ink/80">
          비밀번호{mode === "signup" && " (8자 이상)"}
        </label>
        <input
          id="password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base text-ink focus:border-ink/50 focus:outline-none focus:ring-2 focus:ring-ink/10"
          required
        />
      </div>

      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="h-12 w-full rounded-xl bg-ink text-base font-medium text-paper transition hover:bg-ink/90 disabled:opacity-50"
      >
        {busy ? copy.busy : copy.submit}
      </button>

      <p className="text-center text-[15px] text-ink/70">
        {copy.switchText}{" "}
        <Link href={switchHref} className="inline-block py-3 font-medium text-ink underline underline-offset-4">
          {copy.switchLabel}
        </Link>
      </p>
    </form>
  );
}
