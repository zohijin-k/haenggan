/** @type {import('next').NextConfig} */
const nextConfig = {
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
