"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EpubReader, { type ReaderHandle, type ReaderSelection, type TocItem } from "./EpubReader";
import GroupPanel from "./GroupPanel";
import NoteSheet from "./NoteSheet";
import SelectionToolbar from "./SelectionToolbar";
import StatusBadge from "./StatusBadge";
import { ClientApiError, api, errorMessage } from "@/lib/api";
import { isAdvance, isRevealedAt } from "@/lib/cfi";
import { ANONYMOUS_LINE_COLOR } from "@/lib/palette";
import { canWriteHighlights } from "@/lib/rules";
import type { GroupState, HighlightView, ProgressResult } from "@/lib/apiTypes";

const POLL_MS = 15_000;
const PROGRESS_DELAY_MS = 600;

export default function ReadingRoom({ initial, myNoteFont }: { initial: GroupState; myNoteFont: string }) {
  const code = initial.code;
  const [group, setGroup] = useState(initial);
  const [highlights, setHighlights] = useState<HighlightView[]>([]);
  const [bookData, setBookData] = useState<ArrayBuffer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [tocOpen, setTocOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [location, setLocation] = useState<{ percentage: number; href: string } | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [composing, setComposing] = useState(false);
  const [viewIds, setViewIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const readerRef = useRef<ReaderHandle>(null);

  // 서버가 확인해 준 내 진행 위치. 남의 메모를 화면에 그릴지는 이 값으로 한 번 더 확인한다.
  const furthestRef = useRef<string | null>(initial.me.furthestCfi);
  const pending = useRef<{ cfi: string; percentage: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void>>(Promise.resolve());
  const sentPct = useRef<number>(initial.me.percentage);

  const handleAuthError = useCallback((err: unknown) => {
    if (err instanceof ClientApiError && err.status === 401) {
      window.location.assign(`/login?next=${encodeURIComponent(`/session/${code}`)}`);
      return true;
    }
    if (err instanceof ClientApiError && err.status === 404) {
      window.location.assign("/library");
      return true;
    }
    return false;
  }, [code]);

  const refresh = useCallback(async () => {
    try {
      const [g, h] = await Promise.all([
        api<{ group: GroupState }>(`/api/groups/${code}`),
        api<{ highlights: HighlightView[] }>(`/api/groups/${code}/highlights`),
      ]);
      setGroup(g.group);
      setHighlights(h.highlights);
      // 다른 탭에서 더 멀리 읽었으면 그 값을 따른다(앞으로만).
      const server = g.group.me.furthestCfi;
      if (server && (furthestRef.current === null || safeAdvance(server, furthestRef.current))) furthestRef.current = server;
    } catch (err) {
      handleAuthError(err);
    }
  }, [code, handleAuthError]);

  // 책 파일은 멤버 전용 API에서 받아 epub.js에 그대로 넘긴다(공개 URL 없음).
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/groups/${code}/book`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.arrayBuffer();
        if (!cancelled) setBookData(data);
      })
      .catch(() => !cancelled && setLoadError("책을 불러오지 못했어요. 새로고침해 주세요."));
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [code, refresh]);

  // 15초마다, 그리고 창에 다시 돌아올 때 새로 받는다.
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && void refresh(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const sendProgress = useCallback(async () => {
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    try {
      const res = await api<ProgressResult>(`/api/groups/${code}/progress`, {
        method: "PUT",
        json: next,
      });
      sentPct.current = Math.max(sentPct.current, res.percentage);
      if (res.advanced && res.furthestCfi) {
        furthestRef.current = res.furthestCfi;
        // 더 읽었으니 새로 보일 메모가 있을 수 있다.
        await refresh();
      }
    } catch (err) {
      handleAuthError(err);
    }
  }, [code, refresh, handleAuthError]);

  // 대기 중인 진행 위치를 바로 보낸다. 메모를 남기기 전에 불러, 서버가 최신 위치로 판단하게 한다.
  const flushProgress = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    inflight.current = inflight.current.then(sendProgress);
    await inflight.current;
  }, [sendProgress]);

  const onLocationChange = useCallback(
    ({ cfi, percentage, href }: { cfi: string; percentage: number; href: string }) => {
      setLocation({ percentage, href });
      const pct = Math.min(1, Math.max(0, percentage));
      // 더 멀리 갔거나, 가장 먼 위치 그대로인데 진행률만 새로 계산된 경우(위치 색인 완료)에 보낸다.
      const samePlaceBetterPct = cfi === furthestRef.current && pct > sentPct.current;
      if (!safeAdvance(cfi, furthestRef.current) && !samePlaceBetterPct) return;
      if (pending.current && !safeAdvance(cfi, pending.current.cfi) && cfi !== pending.current.cfi) return;
      pending.current = { cfi, percentage: pct };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flushProgress(), PROGRESS_DELAY_MS);
    },
    [flushProgress]
  );

  // 서버가 이미 걸러서 주지만, 화면에서도 한 번 더 확인한다. 비교하다 오류가 나면 숨기는 쪽으로.
  const visible = useMemo(
    () => highlights.filter((h) => h.author?.isMe || isRevealedAt(h.cfiRange, furthestRef.current)),
    // furthestRef는 refresh 뒤에 highlights와 함께 바뀐다
    [highlights]
  );
  const marks = useMemo(
    () => visible.map((h) => ({ id: h.id, cfiRange: h.cfiRange, color: h.author?.color ?? ANONYMOUS_LINE_COLOR })),
    [visible]
  );
  const myHighlightCount = highlights.filter((h) => h.author?.isMe).length;
  const writeBlocked = canWriteHighlights(group.status);
  const myColor = group.me.color;

  async function saveHighlight(note: string) {
    if (!selection) return;
    setBusy(true);
    setSheetError(null);
    try {
      await flushProgress();
      const { highlight } = await api<{ highlight: HighlightView }>(`/api/groups/${code}/highlights`, {
        method: "POST",
        json: { cfiRange: selection.cfiRange, selectedText: selection.text, chapterHref: selection.chapterHref, note },
      });
      setHighlights((prev) => [...prev, highlight]);
      selection.clear();
      setSelection(null);
      setComposing(false);
    } catch (err) {
      if (!handleAuthError(err)) setSheetError(errorMessage(err));
    }
    setBusy(false);
  }

  async function updateNote(id: string, note: string) {
    setBusyId(id);
    setSheetError(null);
    try {
      const { highlight } = await api<{ highlight: HighlightView }>(`/api/groups/${code}/highlights/${id}`, {
        method: "PATCH",
        json: { note },
      });
      setHighlights((prev) => prev.map((h) => (h.id === id ? highlight : h)));
    } catch (err) {
      if (!handleAuthError(err)) setSheetError(errorMessage(err));
    }
    setBusyId(null);
  }

  async function deleteNote(id: string) {
    setBusyId(id);
    setSheetError(null);
    try {
      await api(`/api/groups/${code}/highlights/${id}`, { method: "DELETE" });
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      setViewIds((prev) => {
        const next = prev?.filter((x) => x !== id) ?? null;
        return next && next.length ? next : null;
      });
    } catch (err) {
      if (!handleAuthError(err)) setSheetError(errorMessage(err));
    }
    setBusyId(null);
  }

  // 선택 버튼 바깥을 누르면(메모를 남기지 않기로 함) 버튼을 닫는다.
  useEffect(() => {
    if (!selection || composing) return;
    const dismiss = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("[data-selection-toolbar]")) return;
      setSelection(null);
    };
    const t = setTimeout(() => document.addEventListener("mousedown", dismiss), 50);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", dismiss);
    };
  }, [selection, composing]);

  const viewEntries = viewIds ? visible.filter((h) => viewIds.includes(h.id)) : [];
  const currentLabel = toc.find((t) => location?.href && t.href.split("#")[0].endsWith(location.href.split("#")[0]))?.label;

  return (
    <div className="flex h-[100dvh] flex-col bg-paper">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-ink/10 px-2">
        <Link href="/library" prefetch={false} aria-label="내 서재" className="flex h-11 w-11 items-center justify-center rounded-full text-lg text-ink hover:bg-ink/5">
          ←
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h1 className="truncate text-base font-medium text-ink">{group.book.title}</h1>
          <StatusBadge status={group.status} />
        </div>
        <button type="button" onClick={() => setTocOpen((v) => !v)} className="h-11 rounded-xl px-3 text-[15px] text-ink hover:bg-ink/5" aria-expanded={tocOpen}>
          목차
        </button>
        <button type="button" onClick={() => setPanelOpen(true)} className="h-11 rounded-xl px-3 text-[15px] text-ink hover:bg-ink/5 lg:hidden">
          모임
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1">
          {loadError ? (
            <p role="alert" className="p-6 text-base text-ink">
              {loadError}
            </p>
          ) : bookData ? (
            <EpubReader
              ref={readerRef}
              bookData={bookData}
              startCfi={initial.me.furthestCfi}
              marks={marks}
              myColor={myColor}
              onReady={setToc}
              onLocationChange={onLocationChange}
              onSelection={(sel) => {
                setSelection(sel);
                setComposing(!sel.rect && !writeBlocked);
                setViewIds(null);
                setSheetError(null);
              }}
              onMarkClick={(ids) => {
                setSelection(null);
                setSheetError(null);
                setViewIds(ids);
              }}
            />
          ) : (
            <p className="flex h-full items-center justify-center text-base text-ink/80" role="status">
              책을 펼치는 중…
            </p>
          )}

          {tocOpen && (
            <nav aria-label="목차" className="absolute inset-x-2 top-2 z-20 max-h-[70%] overflow-y-auto rounded-2xl border border-ink/15 bg-white p-2">
              <ul>
                {toc.map((t) => (
                  <li key={t.href}>
                    <button
                      type="button"
                      onClick={() => {
                        readerRef.current?.display(t.href);
                        setTocOpen(false);
                      }}
                      className="flex h-11 w-full items-center rounded-xl px-3 text-left text-base text-ink hover:bg-ink/5"
                    >
                      {t.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </main>

        <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-ink/10 lg:block">
          <GroupPanel group={group} myHighlightCount={myHighlightCount} onChanged={refresh} />
        </aside>
      </div>

      <footer className="flex h-14 shrink-0 items-center justify-between gap-2 border-t border-ink/10 px-2">
        <button type="button" onClick={() => readerRef.current?.prev()} className="h-11 rounded-xl px-4 text-base text-ink hover:bg-ink/5">
          ‹ 이전
        </button>
        <p className="min-w-0 truncate text-[15px] text-ink/80" data-testid="location">
          {currentLabel ? `${currentLabel} · ` : ""}
          {Math.round((location?.percentage ?? 0) * 100)}%
        </p>
        <button type="button" onClick={() => readerRef.current?.next()} className="h-11 rounded-xl px-4 text-base text-ink hover:bg-ink/5">
          다음 ›
        </button>
      </footer>

      {panelOpen && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-paper lg:hidden" role="dialog" aria-label="모임">
          <div className="sticky top-0 flex h-14 items-center justify-end border-b border-ink/10 bg-paper px-2">
            <button type="button" onClick={() => setPanelOpen(false)} className="h-11 rounded-xl px-4 text-base text-ink hover:bg-ink/5">
              닫기
            </button>
          </div>
          <GroupPanel group={group} myHighlightCount={myHighlightCount} onChanged={refresh} />
        </div>
      )}

      {selection?.rect && !composing && (
        <SelectionToolbar
          rect={selection.rect}
          color={myColor}
          disabledReason={writeBlocked}
          onClick={() => {
            setComposing(true);
            setSheetError(null);
          }}
        />
      )}

      {selection && composing && (
        <NoteSheet
          mode="create"
          quote={selection.text}
          myColor={myColor}
          myNoteFont={myNoteFont}
          busy={busy}
          error={sheetError}
          onSave={saveHighlight}
          onCancel={() => {
            selection.clear();
            setSelection(null);
            setComposing(false);
          }}
        />
      )}

      {viewEntries.length > 0 && (
        <NoteSheet
          mode="view"
          entries={viewEntries}
          canEdit={group.status !== "FINISHED"}
          busyId={busyId}
          error={sheetError}
          onClose={() => setViewIds(null)}
          onUpdate={updateNote}
          onDelete={deleteNote}
        />
      )}
    </div>
  );
}

// 비교하다 오류가 나면 "전진 아님"으로 본다(잘못된 위치를 서버로 보내지 않는다).
function safeAdvance(next: string, prev: string | null): boolean {
  try {
    return isAdvance(next, prev);
  } catch {
    return false;
  }
}
