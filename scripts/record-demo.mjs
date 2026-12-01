// 시연 영상과 보고서 스크린샷을 만든다. 실행 중인 앱(docker compose up)에 브라우저 두 개를 붙여 핵심 흐름을 따라간다.
//   node scripts/record-demo.mjs                 (기본 주소 http://127.0.0.1:3000)
//   BASE_URL=http://... node scripts/record-demo.mjs
// 결과: docs/demo/demo.mp4 (1440×996, 왼쪽 방장 화면 + 오른쪽 멤버 화면, H.264, 저장소에 넣지 않음)
//       docs/images/*.png (보고서 스크린샷)
// 영상 아래 띠에 단계 이름 자막을 넣는다(화면 위에 겹치지 않게 ffmpeg로 따로 그린다). 음성은 없다.
// 뒤에 "코드와 DB" 구간을 붙인다: 스포일러 필터 코드와 그 통합 테스트 실행 결과, 참가 트랜잭션의 FOR UPDATE와
// 동시 참가 테스트 결과, 멤버가 나가기 전후의 highlights 행(psql). 코드는 파일에서, 테스트 결과와 psql 결과는
// 녹화할 때 실제로 실행해서 얻는다. 그래서 통합 테스트 DB(npm run db:test:up)와 compose의 db 서비스가 떠 있어야 한다.
// DEMO_PACE(기본 1.5)로 쉬는 시간을 늘이거나 줄인다. 자막 글꼴은 macOS의 Apple SD Gothic Neo.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import ffmpegPath from "ffmpeg-static";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const ROOT = process.cwd();
const EPUB = path.join(ROOT, "seed", "bombom.epub");
const OUT_VIDEO = path.join(ROOT, "docs", "demo", "demo.mp4");
const IMAGES = path.join(ROOT, "docs", "images");
const SIDE = { width: 720, height: 900 };
const stamp = Date.now();
const PASSWORD = "demo-password-1";
const PACE = Number(process.env.DEMO_PACE ?? 1.5);
const FONT = process.env.DEMO_FONT ?? "/System/Library/Fonts/AppleSDGothicNeo.ttc";
const BAND = 96;

mkdirSync(path.dirname(OUT_VIDEO), { recursive: true });
mkdirSync(IMAGES, { recursive: true });
const videoDir = mkdtempSync(path.join(tmpdir(), "haenggan-demo-"));

const browser = await chromium.launch();
const makeSide = async (role) => {
  const context = await browser.newContext({ viewport: SIDE, baseURL: BASE, recordVideo: { dir: path.join(videoDir, role), size: SIDE } });
  const page = await context.newPage();
  return { context, page };
};
const host = await makeSide("host");
const t0 = Date.now(); // 영상의 0초(방장 화면 녹화 시작)
const member = await makeSide("member");

// 자막은 [시작 초, 글]로 모아 두었다가 ffmpeg로 영상 아래 띠에 그린다.
const captions = [];
function caption(text) {
  captions.push({ start: (Date.now() - t0) / 1000, text });
  console.log(`[자막 ${captions.at(-1).start.toFixed(1)}s] ${text}`);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = (ms) => wait(ms * PACE);
const type = (locator, text) => locator.pressSequentially(text, { delay: 120 });
const shot = (page, name) => page.screenshot({ path: path.join(IMAGES, `${name}.png`) });

async function sectionFrame(page, n) {
  for (let i = 0; i < 150; i++) {
    for (const f of page.frames()) {
      if (f === page.mainFrame()) continue;
      const h = await f.locator("h2").first().textContent({ timeout: 100 }).catch(() => null);
      if (h?.trim() === `구간 ${n}`) return f;
    }
    await wait(100);
  }
  throw new Error(`구간 ${n}을 찾지 못했어요`);
}
async function goToSection(page, n) {
  await page.getByRole("button", { name: "목차" }).click();
  await pause(600);
  await page.getByRole("navigation", { name: "목차" }).getByRole("button", { name: `구간 ${n}` }).click();
  return sectionFrame(page, n);
}
async function openPanel(page) {
  await page.getByRole("button", { name: "모임", exact: true }).click();
  await pause(800);
  return page.getByRole("dialog", { name: "모임" });
}
async function closePanel(page) {
  await page.getByRole("dialog", { name: "모임" }).getByRole("button", { name: "닫기" }).click();
}
// compose의 db 컨테이너에서 psql로 이 모임의 밑줄 행을 조회한다(NULL은 NULL로 보이게).
function psqlHighlights(code) {
  const sql =
    "SELECT left(h.id::text, 8) AS id, h.membership_id, m.nickname, h.note " +
    "FROM highlights h JOIN groups g ON g.id = h.group_id LEFT JOIN memberships m ON m.id = h.membership_id " +
    `WHERE g.invite_code = '${code}' ORDER BY h.created_at;`;
  const shown = `haenggan=# ${sql.replace(/ (FROM|JOIN|LEFT JOIN|WHERE|ORDER BY) /g, "\n           $1 ")}`;
  const out = execFileSync(
    "docker",
    ["compose", "exec", "-T", "db", "psql", "-U", "haenggan", "-d", "haenggan", "-P", "null=NULL", "-c", sql],
    { cwd: ROOT, encoding: "utf8" }
  );
  return `${shown}\n${out.trimEnd()}`;
}
const dbRows = {};

async function signup(page, email) {
  await type(page.getByLabel("이메일"), email);
  await type(page.getByLabel(/비밀번호/), PASSWORD);
  await pause(400);
  await page.getByRole("button", { name: "가입하기" }).click();
}

try {
  // 1. 가입
  await host.page.goto("/signup");
  await member.page.goto("/login");
  caption("1. 회원가입 (이메일·비밀번호)");
  await pause(1500);
  await signup(host.page, `host-${stamp}@demo.test`);
  await host.page.waitForURL(/\/library$/);
  await pause(1500);
  await shot(host.page, "01-library-empty");

  // 2. 모임 만들기
  caption("2. 모임 만들기 — EPUB(「봄·봄」) 올리기, 닉네임·색");
  await host.page.getByRole("link", { name: "새 모임 만들기" }).click();
  await host.page.waitForURL(/\/new$/);
  await host.page.getByTestId("epub-input").setInputFiles(EPUB);
  await host.page.getByRole("button", { name: "봄·봄" }).waitFor();
  await pause(800);
  await type(host.page.getByLabel("이 모임에서 쓸 내 닉네임"), "점순");
  await pause(600);
  await shot(host.page, "02-new-group");
  await host.page.getByRole("button", { name: "모임 만들기" }).click();
  await host.page.waitForURL(/\/session\/[A-Z0-9]{6}$/);
  const code = host.page.url().split("/").pop();
  await sectionFrame(host.page, 1);
  await pause(1500);

  // 3. 읽기 시작과 초대
  caption(`3. 방장이 읽기 시작 → 초대 링크 공유 (/join/${code})`);
  let panel = await openPanel(host.page);
  await pause(1200);
  await panel.getByRole("button", { name: "읽기 시작" }).click();
  await pause(1200);
  await host.page.getByRole("dialog", { name: "읽기를 시작할까요?" }).getByRole("button", { name: "읽기 시작" }).click();
  await pause(1500);
  await closePanel(host.page);
  await pause(800);

  // 4. 참가
  caption("4. 초대 링크로 들어오면 로그인 → 회원가입 → 참가 화면으로 돌아옴");
  await member.page.goto(`/join/${code}`);
  await pause(1500);
  await member.page.getByRole("link", { name: "회원가입" }).click();
  await member.page.waitForURL(/\/signup\?next=/);
  await pause(600);
  await signup(member.page, `member-${stamp}@demo.test`);
  await member.page.waitForURL(new RegExp(`/join/${code}$`));
  await pause(1200);
  await type(member.page.getByLabel("이 모임에서 쓸 내 닉네임"), "덕돌");
  await pause(600);
  await shot(member.page, "03-join");
  await member.page.getByRole("button", { name: "참가하기" }).click();
  await member.page.waitForURL(new RegExp(`/session/${code}$`));
  await sectionFrame(member.page, 1);
  await pause(1500);

  // 5. 멤버가 구간 3에 메모
  caption("5. 멤버가 구간 3까지 읽고 문장을 골라 메모를 남김");
  const m3 = await goToSection(member.page, 3);
  await pause(1500);
  await m3.evaluate(() => {
    const text = document.querySelector("section p").firstChild;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 13);
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await pause(1200);
  await member.page.getByRole("button", { name: "메모 남기기" }).click();
  await pause(600);
  await type(member.page.getByRole("textbox", { name: "메모" }), "여기서부터 점순이가 달라 보인다");
  await pause(800);
  await member.page.getByRole("button", { name: "밑줄 긋기" }).click();
  await pause(1500);

  // 6. 방장은 아직 구간 1: 보이지 않음
  caption("6. 방장은 아직 구간 1 — 안 읽은 곳의 메모는 서버가 내려주지 않음");
  const hostNotes = await (await host.page.request.get(`/api/groups/${code}/highlights`)).json();
  console.log(`  방장이 받은 메모 수: ${hostNotes.highlights.length}`);
  await pause(3500);
  await shot(host.page, "04-host-section1-hidden");

  // 7. 방장이 구간 3에 도착하면 보임
  caption("7. 방장이 구간 3까지 읽으면 멤버의 밑줄과 메모가 나타남");
  await goToSection(host.page, 3);
  const mark = host.page.locator("[data-highlight-ids]").first();
  await mark.waitFor({ state: "attached", timeout: 15_000 });
  await pause(2000);
  await mark.dispatchEvent("click");
  await pause(2500);
  await shot(host.page, "05-host-section3-revealed");
  await host.page.getByRole("button", { name: "닫기" }).click();
  await pause(800);

  // 8. 멤버가 나가면 회색·이름 없음
  caption("8. 멤버가 나가면 그 메모는 이름 없는 회색으로 남음");
  dbRows.before = psqlHighlights(code);
  panel = await openPanel(member.page);
  await pause(800);
  await panel.getByRole("button", { name: "모임 나가기" }).click();
  await pause(2500);
  await member.page.getByRole("dialog", { name: "모임을 나갈까요?" }).getByRole("button", { name: "나가기" }).click();
  await member.page.waitForURL(/\/library$/);
  dbRows.after = psqlHighlights(code);
  await pause(800);
  await host.page.reload();
  await sectionFrame(host.page, 3);
  await host.page.locator("[data-highlight-ids]").first().waitFor({ state: "attached" });
  await pause(1500);
  await host.page.locator("[data-highlight-ids]").first().dispatchEvent("click");
  await pause(2500);
  await shot(host.page, "06-anonymous-note");
  await host.page.getByRole("button", { name: "닫기" }).click();
  await pause(800);

  // 9. 완독
  caption("9. 방장이 완독 처리(되돌릴 수 없음)");
  panel = await openPanel(host.page);
  await pause(800);
  await panel.getByRole("button", { name: "완독 처리" }).click();
  await pause(2000);
  await host.page.getByRole("dialog", { name: "완독 처리할까요?" }).getByRole("button", { name: "완독 처리" }).click();
  await pause(1500);
  await closePanel(host.page);
  const h3 = await sectionFrame(host.page, 3);
  await h3.evaluate(() => {
    const p = document.querySelectorAll("section p")[2];
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, 10);
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(range);
  });
  caption("예외: 완독한 모임에 메모 → \"완독한 모임에는 메모를 남길 수 없어요.\" (서버도 409)");
  await pause(3000);
  await shot(host.page, "07-finished");
  captions.push({ start: (Date.now() - t0) / 1000, text: null });
} finally {
  await host.context.close();
  await member.context.close();
  await browser.close();
}

// 두 화면 영상을 좌우로 붙이고, 아래에 띠를 덧대 역할 이름과 단계 자막을 그린 뒤 H.264 mp4로 만든다.
const webm = (role) => {
  const dir = path.join(videoDir, role);
  return path.join(dir, readdirSync(dir).find((f) => f.endsWith(".webm")));
};
const textFile = (name, text) => {
  const file = path.join(videoDir, `${name}.txt`);
  writeFileSync(file, text);
  return file.replace(/:/g, "\\:");
};
const font = FONT.replace(/:/g, "\\:");
const W = SIDE.width * 2;
const H = SIDE.height + BAND;
const filters = [
  `[0:v][1:v]hstack=inputs=2:shortest=1[s]`,
  `[s]pad=${W}:${H}:0:0:color=0x18181b,` +
    [
      `drawtext=fontfile='${font}':textfile='${textFile("left", "방장 화면")}':x=20:y=${SIDE.height + 12}:fontsize=20:fontcolor=0xa1a1aa`,
      `drawtext=fontfile='${font}':textfile='${textFile("right", "멤버 화면")}':x=${SIDE.width + 20}:y=${SIDE.height + 12}:fontsize=20:fontcolor=0xa1a1aa`,
      ...captions
        .filter((c) => c.text)
        .map((c, i) => {
          const end = captions[captions.indexOf(c) + 1]?.start ?? c.start + 5;
          return `drawtext=fontfile='${font}':textfile='${textFile(`c${i}`, c.text)}':x=(w-text_w)/2:y=${SIDE.height + 46}:fontsize=30:fontcolor=white:enable='between(t,${c.start.toFixed(2)},${end.toFixed(2)})'`;
        }),
    ].join(",") +
    "[v]",
];
const MAIN_VIDEO = path.join(videoDir, "main.mp4");
execFileSync(
  ffmpegPath,
  [
    "-y", "-loglevel", "error",
    "-i", webm("host"), "-i", webm("member"),
    "-filter_complex", filters.join(";"),
    "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "25",
    MAIN_VIDEO,
  ],
  { stdio: "inherit" }
);

// ── 코드와 DB 구간 ──
// 코드는 파일에서 잘라 오고(줄 번호 포함), 테스트 결과는 지금 실행해서 얻는다. 패널마다 PNG 한 장 + 띠 자막.
function excerpt(file, startRe, endRe, mark) {
  const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n");
  const from = lines.findIndex((l) => startRe.test(l));
  if (from < 0) throw new Error(`${file}에서 ${startRe}를 찾지 못했어요`);
  let to = from;
  while (to < lines.length - 1 && !endRe.test(lines[to])) to++;
  return {
    title: `${file}:${from + 1}`,
    lines: lines.slice(from, to + 1).map((text, i) => ({ no: from + 1 + i, text, mark: mark?.test(text) ?? false })),
  };
}
function runTests(file, pattern) {
  const r = spawnSync(
    "npx",
    ["vitest", "run", "--project", "integration", file, "-t", pattern, "--reporter=verbose"],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } }
  );
  const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  if (r.status !== 0) throw new Error(`테스트 실패:\n${out}`);
  const keep = out.split("\n").filter((l) => /✓|×|Test Files|Tests /.test(l)).map((l) => l.replace(/\|integration\| \S+ > /, "").replace(/\s+\d+ms$/, "").trimEnd());
  return { title: `$ npx vitest run --project integration ${file} -t "${pattern}"`, text: keep.join("\n") };
}
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const codeBlock = (c) =>
  `<section class="code"><h3>${esc(c.title)}</h3><pre>${c.lines
    .map((l) => `<span class="ln${l.mark ? " mark" : ""}"><i>${l.no}</i>${esc(l.text) || " "}</span>`)
    .join("")}</pre></section>`;
const termBlock = (t) => `<section class="term"><h3>${esc(t.title)}</h3><pre>${esc(t.text)}</pre></section>`;
function panelHtml(heading, layout, blocks) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: ${W}px; height: ${SIDE.height}px; background: #fafaf9; color: #18181b; padding: 28px 36px;
           font-family: "Apple SD Gothic Neo", sans-serif; overflow: hidden; }
    h2 { font-size: 26px; font-weight: 600; margin-bottom: 18px; }
    .grid { display: grid; gap: 18px; ${layout === "cols" ? "grid-template-columns: 58fr 42fr;" : "grid-template-columns: 1fr;"} }
    .col { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
    section { border-radius: 10px; overflow: hidden; border: 1px solid #e4e4e7; }
    h3 { font: 500 14px Menlo, monospace; padding: 8px 14px; background: #e4e4e7; color: #3f3f46; white-space: pre-wrap; }
    pre { font: 15px/1.5 Menlo, "Apple SD Gothic Neo", monospace; padding: 10px 14px; white-space: pre-wrap; word-break: break-all; }
    .code pre { background: #fff; }
    .ln { display: block; padding-left: 3.2em; text-indent: -3.2em; }
    .ln i { display: inline-block; width: 3.2em; text-indent: 0; color: #a1a1aa; font-style: normal; }
    .mark { background: #fef08a; }
    .term pre { background: #18181b; color: #e4e4e7; }
    .rows .term pre { font-size: 18px; }
  </style></head><body><h2>${esc(heading)}</h2><div class="grid ${layout}">${blocks
    .map((col) => `<div class="col">${col.join("")}</div>`)
    .join("")}</div></body></html>`;
}

execFileSync("npm", ["run", "db:test:up"], { cwd: ROOT, stdio: "ignore" });
const panels = [
  {
    heading: "스포일러 필터 — 서버에서 거른다",
    layout: "cols",
    blocks: [
      [
        codeBlock(excerpt("server/services/reading.ts", /^\/\/ 스포일러 필터는 여기서/, /^}/, /isRevealedAt/)),
        codeBlock(excerpt("lib/cfi.ts", /^export function isRevealedAt/, /^}/, /<= 0|return false/)),
      ],
      [termBlock(runTests("tests/integration/reading.test.ts", "스포일러"))],
    ],
    seconds: 16,
    captions: [
      [0, "코드 1. 남의 메모는 끝 위치 ≤ 내 진행 위치일 때만 응답에 넣는다(내 메모는 전부)"],
      [8, "비교할 수 없으면 숨긴다 — 실제 PostgreSQL에 붙는 통합 테스트로 확인"],
    ],
  },
  {
    heading: "참가 트랜잭션 — 모임 행을 FOR UPDATE로 잠근다",
    layout: "cols",
    blocks: [
      [
        codeBlock(excerpt("server/services/members.ts", /^export async function joinGroup/, /GROUP_FULL/, /"update"|transaction/)),
      ],
      [
        codeBlock(excerpt("server/services/access.ts", /^export async function findGroupByCode/, /^}/, /\.for\(lock\)/)),
        termBlock(runTests("tests/integration/groups.test.ts", "동시에")),
      ],
    ],
    seconds: 15,
    captions: [
      [0, "코드 2. 참가: SELECT … FOR UPDATE로 모임 행을 잠근 채 상태·정원·중복을 확인"],
      [8, "동시에 8명이 참가해도 6명만 — 잠금을 빼면 이 테스트가 실패한다"],
    ],
  },
  {
    heading: "나가기 전후의 highlights 행 (psql, 위 시연의 실제 DB)",
    layout: "rows",
    blocks: [[termBlock({ title: "나가기 전", text: dbRows.before }), termBlock({ title: "나간 뒤", text: dbRows.after })]],
    seconds: 15,
    captions: [
      [0, "DB. 나가기 전: 메모 행의 membership_id에 멤버 id"],
      [7, "나간 뒤: 멤버십이 지워져 membership_id는 NULL(ON DELETE SET NULL), 메모는 남는다"],
    ],
  },
];
const panelBrowser = await chromium.launch();
const panelPage = await panelBrowser.newPage({ viewport: { width: W, height: SIDE.height } });
for (const [i, p] of panels.entries()) {
  await panelPage.setContent(panelHtml(p.heading, p.layout, p.blocks));
  p.png = path.join(videoDir, `panel${i}.png`);
  await panelPage.screenshot({ path: p.png });
}
await panelBrowser.close();

const inputs = ["-i", MAIN_VIDEO];
const parts = ["[0:v]setsar=1,format=yuv420p[m]"];
panels.forEach((p, i) => {
  inputs.push("-loop", "1", "-framerate", "25", "-t", String(p.seconds), "-i", p.png);
  const draws = [
    `drawtext=fontfile='${font}':textfile='${textFile(`pl${i}`, "코드와 DB")}':x=20:y=${SIDE.height + 12}:fontsize=20:fontcolor=0xa1a1aa`,
    ...p.captions.map(([at, text], j) => {
      const end = p.captions[j + 1]?.[0] ?? p.seconds;
      return `drawtext=fontfile='${font}':textfile='${textFile(`p${i}c${j}`, text)}':x=(w-text_w)/2:y=${SIDE.height + 46}:fontsize=30:fontcolor=white:enable='between(t,${at},${end})'`;
    }),
  ];
  parts.push(`[${i + 1}:v]pad=${W}:${H}:0:0:color=0x18181b,${draws.join(",")},fps=25,format=yuv420p,setsar=1[p${i}]`);
});
parts.push(`[m]${panels.map((_, i) => `[p${i}]`).join("")}concat=n=${panels.length + 1}:v=1:a=0[v]`);
execFileSync(
  ffmpegPath,
  [
    "-y", "-loglevel", "error", ...inputs,
    "-filter_complex", parts.join(";"),
    "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-r", "25",
    "-movflags", "+faststart", OUT_VIDEO,
  ],
  { stdio: "inherit" }
);
writeFileSync(path.join(path.dirname(OUT_VIDEO), "db-rows.txt"), `${dbRows.before}\n\n${dbRows.after}\n`);
const mainProbe = spawnSync(ffmpegPath, ["-hide_banner", "-i", MAIN_VIDEO], { encoding: "utf8" }).stderr;
console.log(`시연 부분: ${mainProbe.split("\n").find((l) => /Duration/.test(l))?.trim()}`);
rmSync(videoDir, { recursive: true, force: true });
// ffmpeg -i만 주면 출력 파일이 없어 오류로 끝나지만, 정보(길이·크기)는 stderr에 나온다.
const probe = spawnSync(ffmpegPath, ["-hide_banner", "-i", OUT_VIDEO], { encoding: "utf8" }).stderr;
console.log(`영상: ${OUT_VIDEO}`);
console.log(probe.split("\n").filter((l) => /Duration|Video:/.test(l)).join("\n"));
