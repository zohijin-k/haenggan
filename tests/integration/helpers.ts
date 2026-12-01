// 라우트 핸들러를 실제 Request 객체로 직접 호출하는 도우미.
import { POST as signupPOST } from "@/app/api/auth/signup/route";

type Options = { body?: unknown; cookie?: string; rawBody?: string };

export function request(method: string, path: string, { body, cookie, rawBody }: Options = {}): Request {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined || rawBody !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://haenggan.test${path}`, {
    method,
    headers,
    body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
}

// Set-Cookie에서 "이름=값" 부분만 떼어 다음 요청의 Cookie 헤더로 쓴다.
export function cookieOf(res: Response): string {
  const set = res.headers.get("set-cookie");
  if (!set) throw new Error("Set-Cookie가 없어요");
  return set.split(";")[0];
}

export async function body<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

export const PASSWORD = "correct horse battery";

export async function signupAs(email: string, password = PASSWORD) {
  const res = await signupPOST(request("POST", "/api/auth/signup", { body: { email, password } }));
  if (res.status !== 201) throw new Error(`가입 실패 ${res.status}: ${await res.text()}`);
  const { user } = await body(res);
  return { cookie: cookieOf(res), user: user as { id: string; email: string; noteFont: string } };
}

// ---- 모임·읽기 도우미 ------------------------------------------------------
import { readFileSync } from "node:fs";
import path from "node:path";
import { GET as groupsGET, POST as groupsPOST } from "@/app/api/groups/route";
import { GET as groupGET } from "@/app/api/groups/[code]/route";
import { POST as statusPOST } from "@/app/api/groups/[code]/status/route";
import { POST as joinPOST } from "@/app/api/groups/[code]/members/route";
import { PUT as progressPUT } from "@/app/api/groups/[code]/progress/route";
import { GET as highlightsGET, POST as highlightsPOST } from "@/app/api/groups/[code]/highlights/route";
import { MEMBER_PALETTE } from "@/lib/palette";

export const BOMBOM = readFileSync(path.join(__dirname, "..", "..", "seed", "bombom.epub"));
export const COLORS = MEMBER_PALETTE.map((c) => c.hex);

// 「봄·봄」 EPUB의 위치. 구간 k는 spine의 k번째 항목(/6/2k), 본문은 /4/2(section) 아래 h2(/2) 다음 p(/4, /6, …).
export const at = (section: number, paragraph = 1, offset = 100) =>
  `epubcfi(/6/${2 * section}!/4/2/${2 + 2 * paragraph}/1:${offset})`;
export const range = (section: number, paragraph = 1, from = 0, to = 10) =>
  `epubcfi(/6/${2 * section}!/4/2/${2 + 2 * paragraph},/1:${from},/1:${to})`;

const ctx = (code: string) => ({ params: { code } });

export function multipart(fields: Record<string, string>, file?: { name: string; data: Uint8Array }): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (file) form.set("epub", new File([new Uint8Array(file.data)], file.name, { type: "application/epub+zip" }));
  return form;
}

export function formRequest(path: string, form: FormData, cookie?: string): Request {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  return new Request(`http://haenggan.test${path}`, { method: "POST", headers, body: form });
}

export async function createGroupAs(
  cookie: string,
  { nickname = "방장", color = COLORS[0], name = "봄봄 읽기", data = BOMBOM as Uint8Array } = {}
) {
  const res = await groupsPOST(formRequest("/api/groups", multipart({ nickname, color, name }, { name: "bombom.epub", data }), cookie));
  if (res.status !== 201) throw new Error(`모임 만들기 실패 ${res.status}: ${await res.text()}`);
  return (await body(res)).code as string;
}

export const listGroups = (cookie: string) => groupsGET(request("GET", "/api/groups", { cookie }));
export const groupState = (cookie: string | undefined, code: string) =>
  groupGET(request("GET", `/api/groups/${code}`, { cookie }), ctx(code));
export const join = (cookie: string, code: string, b: Record<string, unknown>) =>
  joinPOST(request("POST", `/api/groups/${code}/members`, { cookie, body: b }), ctx(code));
export const setStatus = (cookie: string, code: string, to: string, version: number) =>
  statusPOST(request("POST", `/api/groups/${code}/status`, { cookie, body: { to, version } }), ctx(code));
export const putProgress = (cookie: string, code: string, cfi: unknown, percentage: unknown = 0.1) =>
  progressPUT(request("PUT", `/api/groups/${code}/progress`, { cookie, body: { cfi, percentage } }), ctx(code));
export const listHighlights = (cookie: string, code: string) =>
  highlightsGET(request("GET", `/api/groups/${code}/highlights`, { cookie }), ctx(code));
export const postHighlight = (cookie: string, code: string, b: Record<string, unknown>) =>
  highlightsPOST(request("POST", `/api/groups/${code}/highlights`, { cookie, body: b }), ctx(code));

export async function joinAs(cookie: string, code: string, nickname: string, color?: string) {
  const res = await join(cookie, code, { nickname, color });
  if (res.status !== 201) throw new Error(`참가 실패 ${res.status}: ${await res.text()}`);
  return (await body(res)).membership as { membershipId: string; color: string };
}

export async function startReading(cookie: string, code: string) {
  const res = await setStatus(cookie, code, "READING", 0);
  if (res.status !== 200) throw new Error(`읽기 시작 실패 ${res.status}: ${await res.text()}`);
}

export async function writeHighlight(cookie: string, code: string, section: number, note: string | null = "메모") {
  const p = await putProgress(cookie, code, at(section, 3));
  if (p.status !== 200) throw new Error(`진행 위치 실패 ${p.status}`);
  const res = await postHighlight(cookie, code, { cfiRange: range(section, 1), selectedText: "밑줄 문장", note });
  if (res.status !== 201) throw new Error(`메모 실패 ${res.status}: ${await res.text()}`);
  return (await body(res)).highlight as { id: string };
}
