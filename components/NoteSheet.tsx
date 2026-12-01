"use client";

import { useState } from "react";
import { noteFontFamily } from "@/lib/noteFonts";
import { ANONYMOUS_LABEL, ANONYMOUS_TEXT_COLOR } from "@/lib/palette";
import type { HighlightView } from "@/lib/apiTypes";

// 밑줄·메모 시트. 새로 쓰기(create)와 보기·고치기(view) 두 가지.
// 메모는 쓴 사람의 계정 글씨체로 보인다. 나간 멤버의 메모는 이름 없이 회색, 기본 글씨체.

type CreateProps = {
  mode: "create";
  quote: string;
  myColor: string;
  myNoteFont: string;
  busy: boolean;
  error: string | null;
  onSave: (note: string) => void;
  onCancel: () => void;
};

type ViewProps = {
  mode: "view";
  entries: HighlightView[];
  canEdit: boolean; // 완독 전이고 내 메모일 때만 true가 의미 있다
  busyId: string | null;
  error: string | null;
  onClose: () => void;
  onUpdate: (id: string, note: string) => void;
  onDelete: (id: string) => void;
};

export default function NoteSheet(props: CreateProps | ViewProps) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-3 sm:px-0">
      <div
        role="dialog"
        aria-label={props.mode === "create" ? "메모 남기기" : "밑줄과 메모"}
        className="w-full max-w-lg animate-inkSpread rounded-2xl border border-ink/15 bg-white p-4"
      >
        {props.mode === "create" ? <CreateBody {...props} /> : <ViewBody {...props} />}
      </div>
    </div>
  );
}

function Quote({ text, color }: { text: string; color: string }) {
  return (
    <p className="line-clamp-3 border-l-2 pl-3 text-[15px] leading-relaxed text-ink/80" style={{ borderColor: color }}>
      “{text}”
    </p>
  );
}

function CreateBody({ quote, myColor, myNoteFont, busy, error, onSave, onCancel }: CreateProps) {
  const [note, setNote] = useState("");
  return (
    <div className="space-y-3">
      <Quote text={quote} color={myColor} />
      <label htmlFor="note-input" className="sr-only">
        메모
      </label>
      <textarea
        id="note-input"
        autoFocus
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder="메모(비워 두면 밑줄만)"
        style={{ fontFamily: noteFontFamily(myNoteFont) }}
        className="w-full resize-none rounded-xl border border-ink/15 bg-paper px-3 py-2 text-xl text-ink placeholder:font-sans placeholder:text-base placeholder:text-ink/50 focus:outline-none focus:ring-2 focus:ring-ink/15"
      />
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-11 rounded-xl px-4 text-base text-ink/80 hover:bg-ink/5">
          취소
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onSave(note)}
          className="h-11 rounded-xl px-4 text-base font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: myColor }}
        >
          {busy ? "남기는 중…" : "밑줄 긋기"}
        </button>
      </div>
    </div>
  );
}

function ViewBody({ entries, canEdit, busyId, error, onClose, onUpdate, onDelete }: ViewProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[15px] text-ink/80">{entries.length > 1 ? `겹친 밑줄 ${entries.length}개` : "밑줄"}</span>
        <button type="button" onClick={onClose} aria-label="닫기" className="h-11 w-11 rounded-full text-lg text-ink/70 hover:bg-ink/5">
          ✕
        </button>
      </div>
      <div className="max-h-[55vh] space-y-4 overflow-y-auto">
        {entries.map((h, i) => {
          const name = h.author?.nickname ?? ANONYMOUS_LABEL;
          const nameColor = h.author?.color ?? ANONYMOUS_TEXT_COLOR;
          const lineColor = h.author?.color ?? ANONYMOUS_TEXT_COLOR;
          const mine = h.author?.isMe === true;
          return (
            <article
              key={h.id}
              data-testid="note-entry"
              data-anonymous={h.author === null ? "true" : "false"}
              className={i > 0 ? "space-y-2 border-t border-ink/10 pt-4" : "space-y-2"}
            >
              <p className="text-[15px] font-medium" style={{ color: nameColor }} data-testid="note-author">
                {name}
                {mine && <span className="font-normal text-ink/70"> (나)</span>}
                <span className="font-normal text-ink/70"> · {formatDate(h.createdAt)}</span>
              </p>
              <Quote text={h.selectedText} color={lineColor} />
              {editing === h.id ? (
                <>
                  <textarea
                    autoFocus
                    aria-label="메모 고치기"
                    value={draft}
                    maxLength={1000}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={3}
                    style={{ fontFamily: noteFontFamily(h.author?.noteFont) }}
                    className="w-full resize-none rounded-xl border border-ink/15 bg-paper px-3 py-2 text-xl text-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(null)} className="h-11 rounded-xl px-4 text-base text-ink/80 hover:bg-ink/5">
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={busyId === h.id}
                      onClick={() => {
                        onUpdate(h.id, draft);
                        setEditing(null);
                      }}
                      className="h-11 rounded-xl bg-ink px-4 text-base font-medium text-paper disabled:opacity-50"
                    >
                      저장
                    </button>
                  </div>
                </>
              ) : (
                h.note && (
                  <p
                    data-testid="note-text"
                    className="whitespace-pre-wrap text-2xl leading-snug"
                    // 메모는 쓴 사람의 글씨체로. 나간 멤버는 글씨체 정보가 없으므로 기본 글씨체.
                    style={{ color: h.author ? h.author.color : ANONYMOUS_TEXT_COLOR, fontFamily: noteFontFamily(h.author?.noteFont) }}
                  >
                    {h.note}
                  </p>
                )
              )}
              {mine && canEdit && editing !== h.id && (
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(h.note ?? "");
                      setEditing(h.id);
                    }}
                    className="h-11 rounded-xl px-3 text-[15px] text-ink/80 hover:bg-ink/5"
                  >
                    고치기
                  </button>
                  <button
                    type="button"
                    disabled={busyId === h.id}
                    onClick={() => onDelete(h.id)}
                    className="h-11 rounded-xl px-3 text-[15px] text-danger hover:bg-danger/5 disabled:opacity-50"
                  >
                    지우기
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(d);
}
