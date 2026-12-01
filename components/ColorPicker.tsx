"use client";

import { MEMBER_PALETTE } from "@/lib/palette";

const NAMES: Record<string, string> = { moss: "이끼", clay: "흙", dusk: "저녁", amber: "호박", teal: "청록", rose: "장미" };

// 6색 중 하나를 고른다. 다른 사람이 쓰는 색은 고를 수 없다.
export default function ColorPicker({
  value,
  taken = [],
  onChange,
  disabled = false,
  label = "내 밑줄 색",
}: {
  value: string | null;
  taken?: readonly string[];
  onChange: (hex: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {MEMBER_PALETTE.map((c) => {
        const isTaken = taken.includes(c.hex) && c.hex !== value;
        const selected = value === c.hex;
        return (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${NAMES[c.name] ?? c.name}${isTaken ? " (사용 중)" : ""}`}
            disabled={disabled || isTaken}
            onClick={() => onChange(c.hex)}
            className={`relative h-11 w-11 rounded-full border-2 transition disabled:cursor-not-allowed ${
              selected ? "border-ink" : "border-transparent"
            }`}
          >
            <span
              className={`absolute inset-1 rounded-full ${isTaken ? "opacity-25" : ""}`}
              style={{ backgroundColor: c.hex }}
            />
            {isTaken && <span className="absolute inset-0 flex items-center justify-center text-base text-ink/70">✕</span>}
          </button>
        );
      })}
    </div>
  );
}
