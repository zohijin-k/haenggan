// npm run seed의 실행기.
// - 개발 환경(esbuild가 있음): scripts/seed.ts를 dist/seed.cjs로 묶은 뒤 실행한다.
// - Docker 이미지(esbuild 없음): 이미지 빌드 때 묶어 둔 dist/seed.cjs를 바로 실행한다.
// `--build-only`면 묶기만 한다(Dockerfile에서 사용).
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, "dist", "seed.cjs");

let esbuild = null;
try {
  esbuild = await import("esbuild");
} catch {
  esbuild = null;
}

if (esbuild && existsSync(path.join(root, "scripts", "seed.ts"))) {
  await esbuild.build({
    entryPoints: [path.join(root, "scripts", "seed.ts")],
    outfile: out,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    external: ["pg-native"],
    logLevel: "warning",
  });
}
if (process.argv.includes("--build-only")) process.exit(0);
if (!existsSync(out)) {
  console.error("[행간 시드] dist/seed.cjs가 없어요. 개발 환경에서는 npm ci 후 다시 실행해 주세요.");
  process.exit(1);
}
createRequire(import.meta.url)(out);
