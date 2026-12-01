"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
// epub.js를 이 화면의 첫 번들에 함께 넣는다. 동적으로 불러오면 화면 코드가 다 실행된 뒤에야 받기 시작해서
// 느린 회선에서 첫 화면이 1초 넘게 늦어졌다(docs/report.md 측정). 모듈을 불러올 때 window를 쓰지 않아 서버 렌더링에서도 안전하다.
import ePub from "epubjs";
import { installEpubQueueTick } from "@/lib/epubQueueTick";
import { withAlpha } from "@/lib/palette";

installEpubQueueTick();

type SelectionRect = { x: number; y: number; width: number; height: number };

export type ReaderSelection = {
  cfiRange: string;
  text: string;
  chapterHref: string | null;
  rect: SelectionRect | null;
  clear: () => void;
};

export type TocItem = { label: string; href: string };

export type ReaderMark = { id: string; cfiRange: string; color: string };

export type ReaderHandle = {
  next: () => void;
  prev: () => void;
  display: (target: string) => void;
};

type Props = {
  bookData: ArrayBuffer;
  startCfi: string | null;
  marks: ReaderMark[];
  myColor: string;
  onReady?: (toc: TocItem[]) => void;
  onSelection?: (sel: ReaderSelection) => void;
  onLocationChange?: (loc: { cfi: string; percentage: number; href: string }) => void;
  // 겹치는 밑줄을 한꺼번에 눌렀을 수도 있어서 그 자리의 밑줄 id를 모두 넘긴다.
  onMarkClick?: (highlightIds: string[]) => void;
};

const READER_FONT = `"Pretendard Variable", "Pretendard", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif`;

// iframe 안 문서에는 Tailwind가 닿지 않아 CSS를 직접 넣는다. 본문 17px.
const READER_CSS = `
  body, body * { font-family: ${READER_FONT} !important; }
  body { font-size: 17px !important; line-height: 1.8 !important; color: #18181b; }
  mark { background: transparent !important; }
`;

function selectionCss(color: string) {
  return `::selection { background: ${withAlpha(color, 0.3)} !important; }`;
}

// epub.js는 밑줄을 CFI로 구분해서 같은 CFI에는 하나만 그릴 수 있다. 같은 문장에 여러 사람이 그었으면
// 한 줄로 묶고, 누르면 묶인 메모를 모두 보여 준다.
function groupByCfi(marks: ReaderMark[]): Map<string, { ids: string[]; color: string }> {
  const map = new Map<string, { ids: string[]; color: string }>();
  for (const m of marks) {
    const g = map.get(m.cfiRange);
    if (g) g.ids.push(m.id);
    else map.set(m.cfiRange, { ids: [m.id], color: m.color });
  }
  return map;
}

const EpubReader = forwardRef<ReaderHandle, Props>(function EpubReader(
  { bookData, startCfi, marks, myColor, onReady, onSelection, onLocationChange, onMarkClick },
  ref
) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<any>(null);
  const drawn = useRef<Map<string, string>>(new Map()); // cfi → "ids|color"
  const overlapGroups = useRef<Record<string, string[]>>({});
  const callbacks = useRef({ onReady, onSelection, onLocationChange, onMarkClick });
  callbacks.current = { onReady, onSelection, onLocationChange, onMarkClick };
  const myColorRef = useRef(myColor);
  myColorRef.current = myColor;
  const marksRef = useRef(marks);
  marksRef.current = marks;
  // 첫 화면을 다 그릴 때까지 빈 화면 대신 안내 한 줄을 보인다.
  const [opened, setOpened] = useState(false);

  useImperativeHandle(ref, () => ({
    next: () => renditionRef.current?.next(),
    prev: () => renditionRef.current?.prev(),
    display: (target: string) => renditionRef.current?.display(target),
  }));

  // 밑줄(SVG line)을 다시 칠하고, 같은 줄에서 겹치는 것은 조금씩 아래로 내려 서로 가리지 않게 한다.
  const restyle = useRef(() => {});
  restyle.current = () => {
    const root = viewerRef.current;
    if (!root) return;
    for (const rect of Array.from(root.querySelectorAll("g.hg-underline rect"))) rect.setAttribute("stroke", "none");
    const lines = Array.from(root.querySelectorAll("svg line")) as SVGLineElement[];
    const buckets = new Map<number, SVGLineElement[]>();
    for (const ln of lines) {
      const key = Math.round(parseFloat(ln.getAttribute("y1") || "0") / 4);
      buckets.set(key, [...(buckets.get(key) ?? []), ln]);
    }
    const groupMap: Record<string, string[]> = {};
    for (const group of buckets.values()) {
      group.sort((a, b) => parseFloat(a.getAttribute("x1") || "0") - parseFloat(b.getAttribute("x1") || "0"));
      const laneEnd: number[] = [];
      let cluster: string[] = [];
      let clusterEnd = -Infinity;
      for (const ln of group) {
        const x1 = parseFloat(ln.getAttribute("x1") || "0");
        const x2 = parseFloat(ln.getAttribute("x2") || "0");
        let lane = 0;
        while (lane < laneEnd.length && laneEnd[lane] > x1 + 0.5) lane++;
        laneEnd[lane] = x2;
        const g = ln.parentElement as unknown as SVGGElement | null;
        const color = g?.dataset?.color || "#18181b";
        const ids = (g?.dataset?.highlightIds || "").split(",").filter(Boolean);
        ln.setAttribute("stroke", color);
        ln.setAttribute("stroke-width", "2");
        ln.setAttribute("stroke-opacity", "0.95");
        ln.setAttribute("stroke-linecap", "round");
        ln.setAttribute("transform", `translate(0, ${lane * 3})`);
        if (ids.length) {
          if (cluster.length && x1 <= clusterEnd + 0.5) cluster.push(...ids);
          else {
            for (const id of cluster) groupMap[id] = cluster;
            cluster = [...ids];
          }
          clusterEnd = Math.max(clusterEnd, x2);
        }
      }
      for (const id of cluster) groupMap[id] = cluster;
    }
    overlapGroups.current = groupMap;
  };

  // 받은 밑줄 목록과 화면의 밑줄을 맞춘다: 없어진 것·색이 바뀐 것은 지우고, 새로 생긴 것은 그린다.
  const sync = useRef(() => {});
  sync.current = () => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    const wanted = groupByCfi(marksRef.current);
    for (const [cfi, key] of Array.from(drawn.current)) {
      const w = wanted.get(cfi);
      if (!w || `${w.ids.join(",")}|${w.color}` !== key) {
        try {
          rendition.annotations.remove(cfi, "underline");
        } catch {
          // 이미 사라진 밑줄
        }
        drawn.current.delete(cfi);
      }
    }
    for (const [cfi, w] of wanted) {
      if (drawn.current.has(cfi)) continue;
      try {
        rendition.annotations.underline(
          cfi,
          { color: w.color, highlightIds: w.ids.join(",") },
          () => {
            const group = overlapGroups.current[w.ids[0]] ?? w.ids;
            callbacks.current.onMarkClick?.(Array.from(new Set([...w.ids, ...group])));
          },
          "hg-underline",
          // epub.js 기본값은 그룹(g)에 stroke=black(투명도 0.3)을 줘서, 밑줄과 함께 그려지는 클릭 영역 사각형에
          // 얇은 테두리가 생긴다. 그룹의 stroke를 끄고 선(line)에만 색을 칠한다.
          { stroke: "none", "stroke-opacity": "1", "mix-blend-mode": "normal" }
        );
        drawn.current.set(cfi, `${w.ids.join(",")}|${w.color}`);
      } catch {
        // 아직 그 장이 그려지지 않았을 수 있다. 다음 이동 때 다시 그린다.
      }
    }
    restyle.current();
  };

  useEffect(() => {
    const root = viewerRef.current;
    if (!root || typeof MutationObserver === "undefined") return;
    let scheduled = false;
    let alive = true;
    const observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        if (!alive) return;
        observer.disconnect();
        try {
          restyle.current();
        } finally {
          observer.observe(root, { childList: true, subtree: true });
        }
      });
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let book: any = null;
    const drawnMarks = drawn.current;
    let indexTimer: ReturnType<typeof setTimeout> | null = null;
    setOpened(false);
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") renditionRef.current?.next();
      if (e.key === "ArrowLeft") renditionRef.current?.prev();
    };

    (async () => {
      if (cancelled || !viewerRef.current) return;
      book = ePub(bookData.slice(0));
      const rendition = book.renderTo(viewerRef.current, {
        width: "100%",
        height: "100%",
        spread: "auto",
        flow: "paginated",
      });
      renditionRef.current = rendition;
      drawn.current.clear();

      rendition.hooks.content.register((contents: any) => {
        try {
          contents.addStylesheetCss(READER_CSS, "hg-reader-base");
          contents.addStylesheetCss(selectionCss(myColorRef.current), "hg-reader-select");
        } catch {
          // 스타일을 못 넣어도 읽기는 된다
        }
      });

      rendition.on("selected", (cfiRange: string, contents: any) => {
        const selection = contents.window.getSelection();
        const text = selection ? selection.toString() : "";
        if (!text.trim()) return;
        let rect: SelectionRect | null = null;
        try {
          const r = selection.getRangeAt(0).getBoundingClientRect();
          const frame = contents.document?.defaultView?.frameElement as HTMLElement | undefined;
          const f = frame?.getBoundingClientRect();
          rect = { x: (f?.left ?? 0) + r.left + r.width / 2, y: (f?.top ?? 0) + r.top, width: r.width, height: r.height };
        } catch {
          rect = null;
        }
        callbacks.current.onSelection?.({
          cfiRange,
          text,
          chapterHref: rendition.location?.start?.href ?? null,
          rect,
          clear: () => {
            try {
              selection.removeAllRanges();
            } catch {
              // 무시
            }
          },
        });
      });

      rendition.on("relocated", (location: any) => {
        const cfi = location?.end?.cfi;
        let percentage = 0;
        try {
          percentage = book.locations.length() ? book.locations.percentageFromCfi(cfi) ?? 0 : 0;
        } catch {
          percentage = 0;
        }
        if (cfi) callbacks.current.onLocationChange?.({ cfi, percentage, href: location?.start?.href ?? "" });
        sync.current();
      });
      rendition.on("rendered", () => sync.current());
      rendition.on("keyup", keyHandler);
      window.addEventListener("keyup", keyHandler);

      await rendition.display(startCfi || undefined);
      if (cancelled) return;
      setOpened(true);
      const nav = await book.loaded.navigation;
      callbacks.current.onReady?.((nav?.toc ?? []).map((t: any) => ({ label: String(t.label).trim(), href: t.href })));
      // 위치 색인(진행률 계산용)은 본문을 그린 뒤에, 첫 화면 그리기와 겹치지 않게 조금 미뤄서 만든다.
      // 다 만들어지면 지금 위치의 진행률을 다시 알린다.
      await new Promise<void>((resolve) => (indexTimer = setTimeout(resolve, 300)));
      if (cancelled) return;
      book.locations
        .generate(1000)
        .then(() => {
          if (cancelled) return;
          const loc = rendition.currentLocation?.();
          const cfi = loc?.end?.cfi;
          if (cfi) {
            const percentage = book.locations.percentageFromCfi(cfi) ?? 0;
            callbacks.current.onLocationChange?.({ cfi, percentage, href: loc?.start?.href ?? "" });
          }
        })
        .catch(() => {
          // 위치 색인을 못 만들어도 읽기는 된다(진행률이 0으로 보일 뿐)
        });
    })();

    return () => {
      cancelled = true;
      if (indexTimer) clearTimeout(indexTimer);
      window.removeEventListener("keyup", keyHandler);
      try {
        renditionRef.current?.destroy();
        book?.destroy();
      } catch {
        // 정리 중 오류는 무시
      }
      renditionRef.current = null;
      drawnMarks.clear();
    };
    // startCfi는 처음 열 때만 쓴다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookData]);

  useEffect(() => {
    sync.current();
  }, [marks]);

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    try {
      for (const c of rendition.getContents?.() ?? []) c.addStylesheetCss(selectionCss(myColor), "hg-reader-select");
    } catch {
      // 무시
    }
  }, [myColor]);

  return (
    <div className="relative h-full w-full">
      <div ref={viewerRef} className="epub-container h-full w-full" data-testid="reader" />
      {!opened && (
        <p className="absolute inset-0 flex items-center justify-center bg-paper text-base text-ink/80" role="status">
          책을 펼치는 중…
        </p>
      )}
    </div>
  );
});

export default EpubReader;
