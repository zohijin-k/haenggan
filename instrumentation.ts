// 서버가 시작될 때 한 번 실행된다. Node 런타임에서만 마이그레이션을 적용한다(instrumentation.node.ts).
// 조건을 이 형태로 두어야 Edge용 번들에서 pg 같은 Node 전용 모듈이 빠진다.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { applyMigrationsOnStart } = await import("./instrumentation.node");
    await applyMigrationsOnStart();
  }
}
