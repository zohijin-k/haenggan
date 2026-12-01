// 브라우저에서 API를 부르는 도우미. 오류는 서버가 준 한 줄 메시지를 그대로 들고 온다.
export class ClientApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

type Init = Omit<RequestInit, "body"> & { json?: unknown; body?: BodyInit };

export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  let body = rest.body;
  if (json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  let res: Response;
  try {
    res = await fetch(path, { ...rest, headers, body, cache: "no-store" });
  } catch {
    throw new ClientApiError(0, "NETWORK", "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ClientApiError(res.status, data?.error?.code ?? "UNKNOWN", data?.error?.message ?? "잠시 후 다시 시도해 주세요.");
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  return err instanceof ClientApiError ? err.message : "잠시 후 다시 시도해 주세요.";
}
