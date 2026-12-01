"use client";

import { useState } from "react";
import { normalizeInviteCode } from "@/lib/rules";

export default function JoinCodeForm() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const normalized = normalizeInviteCode(code);
        if (!normalized) return setError("초대 코드는 영문·숫자 6자리예요.");
        window.location.assign(`/join/${normalized}`);
      }}
    >
      <label htmlFor="code" className="block text-[15px] text-ink/80">
        초대 코드
      </label>
      <input
        id="code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        autoCapitalize="characters"
        autoComplete="off"
        maxLength={6}
        placeholder="예: 3F7K9Q"
        className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base uppercase tracking-[0.2em] text-ink placeholder:tracking-normal placeholder:text-ink/50 focus:border-ink/50 focus:outline-none"
      />
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
      <button type="submit" className="h-12 w-full rounded-xl bg-ink text-base font-medium text-paper">
        다음
      </button>
    </form>
  );
}
