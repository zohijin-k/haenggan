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
