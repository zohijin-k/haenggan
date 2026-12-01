"use client";

import { useEffect, useRef } from "react";

// 되돌리기 어려운 행동(읽기 시작, 완독 처리, 나가기, 삭제) 전에 묻는 창.
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-4 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-2xl bg-white p-5">
        <h2 id="confirm-title" className="text-lg font-medium text-ink">
          {title}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-ink/80">{message}</p>
        {error && (
          <p role="alert" className="mt-3 text-[15px] text-danger">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className="h-11 rounded-xl px-4 text-base text-ink/80 hover:bg-ink/5">
            취소
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`h-11 rounded-xl px-4 text-base font-medium text-white disabled:opacity-50 ${danger ? "bg-danger" : "bg-ink"}`}
          >
            {busy ? "처리 중…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
