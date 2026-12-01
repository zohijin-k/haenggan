"use client";

import { useRef, useState } from "react";
import ColorPicker from "./ColorPicker";
import { api, errorMessage } from "@/lib/api";
import { extractEpubMeta } from "@/lib/epubMeta";
import { MEMBER_PALETTE } from "@/lib/palette";

const MAX_MB = 30;

export default function CreateGroupForm() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [bookTitle, setBookTitle] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [color, setColor] = useState<string>(MEMBER_PALETTE[0].hex);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pick(f: File) {
    setError(null);
    if (!/\.epub$/i.test(f.name)) {
      setError("EPUB 파일(.epub)만 올릴 수 있어요.");
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`EPUB은 ${MAX_MB}MB까지 올릴 수 있어요.`);
      return;
    }
    setFile(f);
    setBookTitle(null);
    // 미리보기용. 실제 검사·제목은 서버가 정한다.
    try {
      const meta = await extractEpubMeta(f);
      setBookTitle(meta.title);
      setName((prev) => prev || meta.title);
    } catch {
      setBookTitle(f.name.replace(/\.epub$/i, ""));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!file) return setError("함께 읽을 EPUB 파일을 골라 주세요.");
    if (!nickname.trim()) return setError("이 모임에서 쓸 닉네임을 정해 주세요.");
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("epub", file);
    form.set("name", name);
    form.set("nickname", nickname);
    form.set("color", color);
    try {
      const { code } = await api<{ code: string }>("/api/groups", { method: "POST", body: form });
      window.location.assign(`/session/${code}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <span className="mb-2 block text-[15px] text-ink/80">함께 읽을 책 (EPUB)</span>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex min-h-[56px] w-full items-center rounded-xl border border-dashed border-ink/30 bg-white px-4 py-3 text-left text-base text-ink"
        >
          {file ? bookTitle ?? "책 정보를 읽는 중…" : "파일 고르기"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".epub,application/epub+zip"
          className="sr-only"
          aria-label="EPUB 파일"
          data-testid="epub-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
          }}
        />
      </div>

      <div>
        <label htmlFor="group-name" className="mb-2 block text-[15px] text-ink/80">
          모임 이름
        </label>
        <input
          id="group-name"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder="비워 두면 책 제목"
          className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base text-ink placeholder:text-ink/50 focus:border-ink/50 focus:outline-none"
        />
      </div>

      <div>
        <label htmlFor="nickname" className="mb-2 block text-[15px] text-ink/80">
          이 모임에서 쓸 내 닉네임
        </label>
        <input
          id="nickname"
          value={nickname}
          maxLength={12}
          onChange={(e) => setNickname(e.target.value)}
          className="h-12 w-full rounded-xl border border-ink/20 bg-white px-4 text-base text-ink focus:border-ink/50 focus:outline-none"
        />
      </div>

      <div>
        <span className="mb-2 block text-[15px] text-ink/80">내 밑줄 색</span>
        <ColorPicker value={color} onChange={setColor} />
      </div>

      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-ink text-base font-medium text-paper disabled:opacity-50">
        {busy ? "만드는 중…" : "모임 만들기"}
      </button>
    </form>
  );
}
