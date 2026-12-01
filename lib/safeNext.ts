// 로그인·회원가입 뒤 돌아갈 경로(?next=)를 검사한다. 같은 사이트 안의 경로만 허용해서
// "//evil.example" 같은 값으로 외부 사이트에 보내는 오픈 리다이렉트를 막는다.
export const DEFAULT_AFTER_LOGIN = "/library";

export function safeNextPath(raw: unknown, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return fallback;
  if (!raw.startsWith("/")) return fallback;
  // 브라우저는 "//host"와 "/\host"를 다른 사이트로 해석한다. 역슬래시·제어 문자는 어디에 있든 거절한다.
  if (raw.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  // 로그인 화면으로 되돌아가는 고리를 막는다.
  if (/^\/(login|signup)(?:[/?#]|$)/.test(raw)) return fallback;
  return raw;
}
