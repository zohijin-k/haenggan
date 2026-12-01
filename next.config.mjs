/** @type {import('next').NextConfig} */
// 모든 응답(페이지·API·정적 파일)에 붙이는 보안 헤더.
// 책 화면의 epub.js iframe은 메모리의 책으로 만든 srcdoc/blob 문서라 HTTP 응답이 없어 X-Frame-Options의 영향을 받지 않는다.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig = {
  // 응답에 X-Powered-By: Next.js를 붙이지 않는다.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Docker 이미지를 작게 만들기 위해 필요한 파일만 .next/standalone에 모은다.
  output: "standalone",
  experimental: {
    // instrumentation.ts로 서버 시작 때 마이그레이션을 적용한다.
    instrumentationHook: true,
    // 서버 전용 패키지는 번들하지 않고 node_modules에서 그대로 쓴다.
    serverComponentsExternalPackages: ["pg", "bcryptjs"],
  },
};

export default nextConfig;
