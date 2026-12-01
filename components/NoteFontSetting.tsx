"use client";

import { useState } from "react";
import { NOTE_FONTS } from "@/lib/noteFonts";

// 계정 단위 메모 글씨체 설정. 모든 모임에서, 모든 사람의 화면에 내 메모가 이 글씨체로 보인다.
export default function NoteFontSetting({ initial }: { initial: string }) {
  const [font, setFont] = useState(initial);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(value: string) {
    if (value === font || saving) return;
    setSaving(value);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ noteFont: value }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) setFont(data.user.noteFont);
      else setError(data?.error?.message ?? "저장하지 못했어요.");
    } catch {
      setError("서버에 연결하지 못했어요.");
    }
    setSaving(null);
  }

  return (
    <div>
      <div role="radiogroup" aria-label="메모 글씨체" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {NOTE_FONTS.map((f) => {
          const selected = font === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${f.label} 글씨체`}
              disabled={saving !== null}
              onClick={() => choose(f.value)}
              className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border px-4 py-2 text-left transition sm:min-h-[80px] sm:flex-col sm:items-start sm:justify-center sm:gap-1 ${
                selected ? "border-ink bg-ink text-paper" : "border-ink/20 bg-white text-ink hover:border-ink/40"
              }`}
            >
              <span className="text-[15px]">{saving === f.value ? "저장 중…" : f.label}</span>
              <span className="whitespace-nowrap text-2xl leading-tight" style={{ fontFamily: f.family }}>
                봄이 왔다
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[15px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
