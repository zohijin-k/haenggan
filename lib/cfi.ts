// EPUB CFI 파싱·비교. 서버(스포일러 필터, 진행 위치 전진 판단)와 클라이언트가 같은 함수를 쓴다.
// DOM이 필요 없는 순수 함수다.
//
// 왜 epub.js의 EpubCFI.compare를 서버 판정에 그대로 쓰지 않는가 (docs/design.md 7절):
//   - 빈 문자열과 비교하면 예외 없이 1을 돌려준다. 잘못된 값이 조용히 통과한다.
//   - 범위 CFI는 시작점으로만 비교한다. 스포일러 판정에는 끝점이 필요하다.
// 대신 단위 테스트에서 epub.js를 기준(oracle)으로 같은 결과가 나오는지 대조한다.
//
// 지원하는 형태 (epub.js가 만드는 CFI):
//   epubcfi(/6/4[chap01]!/4/2/1:10)              위치 하나
//   epubcfi(/6/4[chap01]!/4/2,/1:3,/1:20)        범위 = 공통 경로 + 시작 + 끝
// 비교 방법: "!"를 지나는 모든 단계 번호를 정수 배열로 이어 붙여 앞에서부터 비교한다.
//   공통 부분이 같으면 짧은(덜 깊은) 쪽이 앞이다. 단계가 모두 같으면 문자 오프셋을 비교하며,
//   오프셋이 없으면 그 위치의 맨 앞(-1)으로 본다.
// 비교에 쓰지 않는 것: 대괄호 보정 [..](id·텍스트 단서), 치우침 ;s=, 시간 ~, 공간 @.

export type CfiPoint = {
  steps: number[];
  offset: number | null;
};

export type ParsedCfi = {
  start: CfiPoint;
  end: CfiPoint;
  isRange: boolean;
};

export class CfiError extends Error {}

const MAX_CFI_LENGTH = 2048;
const MAX_STEP = 1_000_000;

// 대괄호 보정 안에는 ^로 이스케이프한 문자(^], ^, 등)가 올 수 있다.
const ASSERTION_RE = /\[(?:\^.|[^\]^])*\]/g;

// 경로 하나: (/숫자 | !)+ 뒤에 선택적인 :오프셋, 그 뒤에 선택적인 ~시간 @x:y
const PATH_RE = /^((?:\/\d+|!)+)(?::(\d+))?(?:~\d+(?:\.\d+)?)?(?:@\d+(?:\.\d+)?:\d+(?:\.\d+)?)?$/;
// 범위의 시작·끝 조각: 경로가 비어 있을 수 있다(":3"처럼 오프셋만).
const LOCAL_RE = /^((?:\/\d+|!)*)(?::(\d+))?(?:~\d+(?:\.\d+)?)?(?:@\d+(?:\.\d+)?:\d+(?:\.\d+)?)?$/;

function toInt(raw: string): number {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n > MAX_STEP) throw new CfiError("CFI 숫자가 너무 커요");
  return n;
}

function parseSteps(raw: string): number[] {
  const steps: number[] = [];
  for (const m of raw.matchAll(/\/(\d+)/g)) steps.push(toInt(m[1]));
  return steps;
}

function parsePath(raw: string, re: RegExp): { steps: number[]; offset: number | null; hasIndirection: boolean } {
  const m = re.exec(raw);
  if (!m) throw new CfiError("CFI 형식이 아니에요");
  return {
    steps: parseSteps(m[1] ?? ""),
    offset: m[2] !== undefined ? toInt(m[2]) : null,
    hasIndirection: (m[1] ?? "").includes("!"),
  };
}

export function parseCfi(input: unknown): ParsedCfi {
  if (typeof input !== "string") throw new CfiError("CFI가 문자열이 아니에요");
  if (input.length === 0 || input.length > MAX_CFI_LENGTH) throw new CfiError("CFI 길이가 올바르지 않아요");
  const outer = /^epubcfi\((.*)\)$/.exec(input.trim());
  if (!outer) throw new CfiError("epubcfi(...) 형태가 아니에요");

  // 보정 표기를 먼저 지워야 그 안의 쉼표가 범위 구분자로 오인되지 않는다.
  const body = outer[1].replace(ASSERTION_RE, "").replace(/;s=[ab]/g, "");
  if (/[[\]]/.test(body)) throw new CfiError("CFI의 대괄호가 짝이 맞지 않아요");

  const parts = body.split(",");
  if (parts.length === 1) {
    const p = parsePath(parts[0], PATH_RE);
    if (!p.hasIndirection) throw new CfiError("CFI에 본문 위치(!)가 없어요");
    const point = { steps: p.steps, offset: p.offset };
    return { start: point, end: point, isRange: false };
  }
  if (parts.length !== 3) throw new CfiError("범위 CFI는 세 부분이어야 해요");

  const base = parsePath(parts[0], PATH_RE);
  if (!base.hasIndirection) throw new CfiError("CFI에 본문 위치(!)가 없어요");
  if (base.offset !== null) throw new CfiError("범위의 공통 경로에는 오프셋이 올 수 없어요");
  const s = parsePath(parts[1], LOCAL_RE);
  const e = parsePath(parts[2], LOCAL_RE);
  if (s.hasIndirection || e.hasIndirection) throw new CfiError("범위 조각에 !가 올 수 없어요");

  const start = { steps: [...base.steps, ...s.steps], offset: s.offset };
  const end = { steps: [...base.steps, ...e.steps], offset: e.offset };
  if (comparePoints(start, end) > 0) throw new CfiError("범위의 시작이 끝보다 뒤에 있어요");
  return { start, end, isRange: true };
}

export function isValidCfi(input: unknown): input is string {
  try {
    parseCfi(input);
    return true;
  } catch {
    return false;
  }
}

export function comparePoints(a: CfiPoint, b: CfiPoint): -1 | 0 | 1 {
  const n = Math.min(a.steps.length, b.steps.length);
  for (let i = 0; i < n; i++) {
    if (a.steps[i] !== b.steps[i]) return a.steps[i] < b.steps[i] ? -1 : 1;
  }
  if (a.steps.length !== b.steps.length) return a.steps.length < b.steps.length ? -1 : 1;
  const ao = a.offset ?? -1;
  const bo = b.offset ?? -1;
  return ao === bo ? 0 : ao < bo ? -1 : 1;
}

// 두 CFI의 시작점을 비교한다(epub.js의 compare와 같은 의미). 잘못된 CFI면 CfiError.
export function compareCfi(a: string, b: string): -1 | 0 | 1 {
  return comparePoints(parseCfi(a).start, parseCfi(b).start);
}

// 진행 위치 전진 판단: 기존 위치가 없거나, 새 위치가 기존보다 뒤면 true.
export function isAdvance(next: string, prev: string | null): boolean {
  if (prev === null) {
    parseCfi(next);
    return true;
  }
  return comparePoints(parseCfi(next).end, parseCfi(prev).end) > 0;
}

// 스포일러 판정: 밑줄의 "끝"이 보는 사람의 진행 위치 이하일 때만 공개한다.
// 아직 아무것도 읽지 않았거나(null) 어느 쪽이든 CFI가 잘못되었으면 공개하지 않는다(안전한 쪽으로).
export function isRevealedAt(highlightCfi: string, furthestCfi: string | null): boolean {
  if (furthestCfi === null) return false;
  try {
    return comparePoints(parseCfi(highlightCfi).end, parseCfi(furthestCfi).end) <= 0;
  } catch {
    return false;
  }
}
