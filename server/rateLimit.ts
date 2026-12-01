// 로그인·회원가입 횟수 제한: (IP, 이메일) 조합마다 15분에 10회. 서버 메모리에만 둔다(서버 1대 기준).
//
// IP를 어디서 얻나:
//   - TRUST_PROXY=true: 앞단 프록시가 붙인 X-Forwarded-For의 첫 값을 쓴다.
//   - TRUST_PROXY=false(기본): X-Forwarded-For를 무시한다. Next.js standalone 서버는 이 헤더를 클라이언트가 안 보냈을 때만
//     소켓 주소로 채우므로(base-server.js의 `??=`), 프록시가 없으면 클라이언트가 마음대로 바꿀 수 있는 값이다.
//     라우트 핸들러에서는 소켓 주소를 직접 얻을 수 없어서, 이때는 IP 자리에 고정값을 넣어 사실상 이메일별로 센다.
//     (위조 가능한 값을 열쇠에 넣으면 매번 바꿔 보내 제한을 피할 수 있다. 대신 남의 이메일로 실패를 쌓아
//     15분 동안 그 이메일의 로그인을 막을 수 있다는 한계가 있다. docs/report.md 보안 절.)
import { ApiError } from "./http";

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_ATTEMPTS = 10;
const MAX_KEYS = 50_000;

const attempts = new Map<string, number[]>();

export function clientIp(request: Request, trustProxy = process.env.TRUST_PROXY?.trim().toLowerCase() === "true"): string {
  if (!trustProxy) return "direct";
  const first = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "unknown";
}

// 시도를 한 번 기록하고, 허용되면 null, 넘었으면 다시 시도할 수 있을 때까지 남은 초를 돌려준다.
export function recordAttempt(key: string, now = Date.now()): number | null {
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) {
    attempts.set(key, recent);
    return Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1000));
  }
  recent.push(now);
  attempts.set(key, recent);
  if (attempts.size > MAX_KEYS) sweep(now);
  return null;
}

function sweep(now: number) {
  for (const [key, times] of attempts) {
    if (times.every((t) => now - t >= WINDOW_MS)) attempts.delete(key);
  }
}

export function resetRateLimits(): void {
  attempts.clear();
}

export function limitAuthAttempt(request: Request, action: "login" | "signup", rawEmail: unknown): void {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const retryAfter = recordAttempt(`${action}|${clientIp(request)}|${email}`);
  if (retryAfter !== null) {
    throw new ApiError(429, "RATE_LIMITED", "잠시 후 다시 시도해 주세요.", { "retry-after": String(retryAfter) });
  }
}
