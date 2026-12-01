// 로그인 세션 토큰의 생성·서명·검증. Web Crypto만 써서 Edge(미들웨어)와 Node(라우트) 양쪽에서 돈다.
//
// 쿠키 값 = "<토큰>.<HMAC-SHA256(토큰, SESSION_SECRET)>"
//   - 토큰: 32바이트 무작위(base64url 43자). DB에는 sha256(토큰)만 저장한다(auth_sessions.id).
//   - 서명: 미들웨어가 DB 없이 위조 쿠키를 걸러낼 수 있게 한다. 만료·로그아웃 여부는 라우트가 DB로 확인한다.

export const SESSION_COOKIE = "hg_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30일 고정

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(data))));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signSessionToken(token: string, secret: string): Promise<string> {
  return `${token}.${await hmac(secret, token)}`;
}

// 서명이 맞으면 토큰을, 아니면 null을 돌려준다.
export async function verifySessionCookie(value: string | undefined | null, secret: string): Promise<string | null> {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const token = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!TOKEN_RE.test(token)) return null;
  return constantTimeEqual(sig, await hmac(secret, token)) ? token : null;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
