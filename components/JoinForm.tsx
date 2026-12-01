"use client";

import { useEffect, useRef, useState } from "react";
import ColorPicker from "./ColorPicker";
import { api, errorMessage } from "@/lib/api";
import { MEMBER_PALETTE } from "@/lib/palette";

export default function JoinForm({ code, takenColors }: { code: string; takenColors: string[] }) {
  const [nickname, setNickname] = useState("");
  const [taken, setTaken] = useState(takenColors);
  const [color, setColor] = useState<string | null>(MEMBER_PALETTE.find((c) => !takenColors.includes(c.hex))?.hex ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nicknameRef = useRef<HTMLInputElement>(null);

  // 화면이 뜨고 스크립트가 붙기 전에 입력한 닉네임은 상태에 들어오지 않는다(느린 휴대폰에서 생길 수 있음).
  // 붙은 직후 칸에 남아 있는 값을 상태로 가져와, 보이는 값과 보내는 값이 같게 한다.
  useEffect(() => {
    const typed = nicknameRef.current?.value;
    if (typed) setNickname(typed);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!nickname.trim()) return setError("이 모임에서 쓸 닉네임을 정해 주세요.");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/groups/${code}/members`, { method: "POST", json: { nickname, color } });
      window.location.assign(`/session/${code}`);
    } catch (err) {
      setError(errorMessage(err));
      // 그사이 다른 사람이 색을 가져갔을 수 있으니 남은 색을 다시 받는다.
      try {
        const { group } = await api<{ group: { takenColors: string[] } }>(`/api/groups/by-code/${code}`);
        setTaken(group.takenColors);
        if (color && group.takenColors.includes(color)) {
          setColor(MEMBER_PALETTE.find((c) => !group.takenColors.includes(c.hex))?.hex ?? null);
        }
      } catch {
        // 미리보기를 다시 못 받아도 오류 문구는 이미 보였다
      }
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <label htmlFor="nickname" className="mb-2 block text-[15px] text-ink/80">
          이 모임에서 쓸 내 닉네임
        </label>
        <input
          id="nickname"
          ref={nicknameRef}
          value={nickname}
          maxLength={12}
          onChange={(e) => setNickname(e.target.value)}
          className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base text-ink focus:border-ink/50 focus:outline-none"
        />
      </div>
      <div>
        <span className="mb-2 block text-[15px] text-ink/80">내 밑줄 색</span>
        <ColorPicker value={color} taken={taken} onChange={setColor} />
      </div>
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-ink text-base font-medium text-paper disabled:opacity-50">
        {busy ? "참가하는 중…" : "참가하기"}
      </button>
    </form>
  );
}
