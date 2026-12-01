// docs/report.md → docs/report.pdf. 저장소에 있는 도구(marked, mermaid, Playwright의 Chromium)만 쓴다.
//   npm run report
// mermaid 도표는 브라우저에서 그린 뒤 PDF로 찍는다. 그림 경로는 docs/ 기준.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { marked } from "marked";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const DOCS = path.join(ROOT, "docs");
const SRC = path.join(DOCS, "report.md");
const OUT = path.join(DOCS, "report.pdf");
const file = (p) => pathToFileURL(path.join(ROOT, p)).href;

const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
marked.use({
  renderer: {
    code({ text, lang }) {
      if (lang === "mermaid") return `<pre class="mermaid">${escapeHtml(text)}</pre>`;
      return `<pre><code>${escapeHtml(text)}</code></pre>`;
    },
  },
});

const body = marked.parse(readFileSync(SRC, "utf8"));
const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<base href="${pathToFileURL(DOCS).href}/">
<title>행간 보고서</title>
<style>
  @font-face { font-family: "Pretendard"; src: url("${file("node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2")}") format("woff2"); font-weight: 45 920; }
  @page { size: A4; margin: 16mm 15mm 18mm; }
  body { font-family: "Pretendard", sans-serif; font-size: 10.5pt; line-height: 1.6; color: #18181b; }
  h1 { font-size: 20pt; margin: 0 0 12pt; }
  h2 { font-size: 14.5pt; margin: 20pt 0 8pt; padding-bottom: 3pt; border-bottom: 1px solid #d4d4d8; break-after: avoid; }
  h3 { font-size: 12pt; margin: 14pt 0 6pt; break-after: avoid; }
  p, li { margin: 4pt 0; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th, td { border: 1px solid #d4d4d8; padding: 4pt 6pt; text-align: left; vertical-align: top; word-break: keep-all; overflow-wrap: anywhere; }
  th { background: #f4f4f5; }
  code { font-family: ui-monospace, Menlo, monospace; font-size: 8.8pt; background: #f4f4f5; padding: 0 2pt; border-radius: 2pt; }
  pre { background: #f4f4f5; padding: 8pt; border-radius: 4pt; white-space: pre-wrap; font-size: 8.8pt; break-inside: avoid; }
  pre code { background: none; padding: 0; }
  pre.mermaid { background: none; text-align: center; padding: 0; break-inside: avoid; }
  /* 도표가 한 쪽 안에 들어가게 높이를 제한한다(ERD가 두 쪽에 걸쳐 앞쪽이 비던 문제). */
  pre.mermaid svg { max-width: 100% !important; max-height: 150mm !important; width: auto !important; height: auto !important; }
  img { width: 100%; max-width: 78mm; border: 1px solid #d4d4d8; }
  td:has(img) { text-align: center; width: 50%; }
</style></head>
<body>${body}
<script src="${file("node_modules/mermaid/dist/mermaid.min.js")}"></script>
<script>
  mermaid.initialize({ startOnLoad: false, theme: "neutral", fontFamily: "Pretendard, sans-serif", securityLevel: "strict" });
  mermaid.run().then(() => { window.__ready = true; }, (e) => { window.__error = String(e); window.__ready = true; });
</script>
</body></html>`;

const dir = mkdtempSync(path.join(tmpdir(), "haenggan-report-"));
const htmlPath = path.join(dir, "report.html");
writeFileSync(htmlPath, html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlPath).href);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
  const error = await page.evaluate(() => window.__error);
  if (error) throw new Error(`mermaid 오류: ${error}`);
  const diagrams = await page.locator("pre.mermaid svg").count();
  const images = await page.evaluate(() => Array.from(document.images).map((i) => [i.getAttribute("src"), i.naturalWidth > 0]));
  const broken = images.filter(([, ok]) => !ok);
  if (broken.length) throw new Error(`그림을 못 불러옴: ${broken.map(([s]) => s).join(", ")}`);
  await page.pdf({
    path: OUT,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="width:100%;text-align:center;font-size:8pt;color:#71717a;">행간 보고서 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
  });
  console.log(`보고서: ${OUT} (도표 ${diagrams}개, 그림 ${images.length}개)`);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
