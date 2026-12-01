// 라우트 핸들러 공통: 오류 형식, JSON 응답, 본문 읽기.
// 오류 본문은 { error: { code, message } }이고 message는 화면에 그대로 띄우는 한 줄이다.

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly headers: Record<string, string> = {}
  ) {
    super(message);
  }
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function errorResponse(err: ApiError): Response {
  return json({ error: { code: err.code, message: err.message } }, { status: err.status, headers: err.headers });
}

export const unauthorized = () => new ApiError(401, "UNAUTHENTICATED", "로그인이 필요해요.");

// 모든 핸들러를 이걸로 감싼다. 예상한 오류는 그대로, 예상하지 못한 오류는 500 한 줄로 바꾼다.
export function handle<A extends unknown[]>(
  fn: (...args: A) => Promise<Response>
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof ApiError) return errorResponse(err);
      console.error("[행간] 처리하지 못한 오류", err);
      return errorResponse(new ApiError(500, "INTERNAL", "잠시 후 다시 시도해 주세요."));
    }
  };
}

const MAX_JSON_BYTES = 64 * 1024;

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "보낸 내용이 너무 커요.");
  }
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "INVALID_JSON", "요청 형식이 올바르지 않아요.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "INVALID_JSON", "요청 형식이 올바르지 않아요.");
  }
  return parsed as Record<string, unknown>;
}
