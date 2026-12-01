// epub.js의 작업 대기열(Queue)은 작업 하나마다 requestAnimationFrame 한 번을 기다린다.
// 첫 쪽을 그리는 데 작업이 9개쯤 필요해서, 브라우저가 프레임을 느리게 그리는 환경(초점이 없는 내장 브라우저 창,
// 백그라운드 탭, 절전 모드)에서는 첫 화면이 "작업 수 × 프레임 간격"만큼 늦는다(1fps에서 4.2초).
// 다음 프레임과 50ms 중 먼저 오는 쪽에 진행하도록 바꾼다. 프레임이 정상이면 지금과 똑같이 동작한다.
//
// 라이브러리 파일을 고치지 않고, Queue 생성자가 `this.tick = requestAnimationFrame`으로 넣는 값을
// 프로토타입의 접근자(getter/setter)로 가로챈다. 내부에서 쓰는 Queue와 같은 모듈이어야 한다. 번들러는 package.json의 "module"(src/)을 쓰므로 src/ 경로로 불러온다.
import Queue from "epubjs/src/utils/queue";

const MAX_WAIT_MS = 50;

function frameOrTimeout(callback: () => void): void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    callback();
  };
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(run);
  setTimeout(run, MAX_WAIT_MS);
}

let installed = false;

export function installEpubQueueTick(): void {
  if (installed) return;
  installed = true;
  Object.defineProperty((Queue as unknown as { prototype: object }).prototype, "tick", {
    configurable: true,
    get: () => frameOrTimeout,
    set: () => {
      // 생성자의 기본값(requestAnimationFrame) 대입은 무시한다
    },
  });
}
