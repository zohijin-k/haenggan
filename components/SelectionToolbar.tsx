"use client";

type Rect = { x: number; y: number; width: number; height: number };

const CARD_W = 200;

// 문장을 고르면 그 자리에 뜨는 "메모 남기기" 버튼. 지금 상태에서 메모를 남길 수 없으면 이유를 한 줄로 보여 준다.
export default function SelectionToolbar({
  rect,
  color,
  disabledReason,
  onClick,
}: {
  rect: Rect;
  color: string;
  disabledReason: string | null;
  onClick: () => void;
}) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 800;
  const vh = typeof window !== "undefined" ? window.innerHeight : 600;
  const above = rect.y - 64 > 8;
  const top = above ? rect.y - 60 : Math.min(rect.y + rect.height + 12, vh - 64);
  const left = Math.min(Math.max(rect.x, CARD_W / 2 + 8), vw - CARD_W / 2 - 8);

  return (
    <div data-selection-toolbar className="fixed z-30" style={{ top, left, width: CARD_W, transform: "translateX(-50%)" }}>
      {disabledReason ? (
        <p role="status" className="rounded-xl border border-ink/15 bg-white px-3 py-2.5 text-center text-[15px] text-ink">
          {disabledReason}
        </p>
      ) : (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-ink/15 bg-white text-base font-medium text-ink"
        >
          <span aria-hidden className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
          메모 남기기
        </button>
      )}
    </div>
  );
}
