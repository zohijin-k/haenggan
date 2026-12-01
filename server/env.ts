// 서버 환경변수. 빌드 때가 아니라 처음 쓰일 때 검사해서, `next build`는 비밀값 없이도 돈다.

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`[행간] 환경변수 ${name}가 비어 있어요. .env.example을 참고하세요.`);
  return v;
}

export function databaseUrl(): string {
  return required("DATABASE_URL");
}

export function sessionSecret(): string {
  const v = required("SESSION_SECRET");
  if (v.length < 32) throw new Error("[행간] SESSION_SECRET은 32자 이상이어야 해요.");
  return v;
}

// HTTPS로 서비스할 때만 true. HTTP 배포에서 true로 두면 브라우저가 쿠키를 저장하지 않아 로그인이 안 된다.
export function cookieSecure(): boolean {
  return process.env.COOKIE_SECURE?.trim().toLowerCase() === "true";
}

export function uploadDir(): string {
  return process.env.UPLOAD_DIR?.trim() || "./data/uploads";
}

// bcrypt 비용. 운영 기본 12. 통합 테스트는 속도를 위해 낮춘다(4~15만 허용).
export function bcryptCost(): number {
  const n = Number(process.env.BCRYPT_COST);
  return Number.isInteger(n) && n >= 4 && n <= 15 ? n : 12;
}
