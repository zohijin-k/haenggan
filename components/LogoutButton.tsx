"use client";

import { useState } from "react";

export default function LogoutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch("/api/auth/logout", { method: "POST" });
        } finally {
          window.location.assign("/login");
        }
      }}
      className="h-11 shrink-0 whitespace-nowrap rounded-xl border border-ink/20 px-4 text-[15px] text-ink transition hover:border-ink/40 disabled:opacity-50"
    >
      로그아웃
    </button>
  );
}
