import path from "node:path";
import { expect, test, type Frame, type Page } from "@playwright/test";
import { expectLayoutRules } from "./layout";

// 핵심 흐름(docs/design.md 1절)을 브라우저 두 개로 확인한다. 책은 시연용 「봄·봄」(구간 1~5).
//   B: 방장. 모임을 만들고 읽기를 시작한다. 처음에는 1구간만 읽은 상태.
//   A: 초대 링크로 참가해 3구간에 메모를 남기고, 나중에 모임을 나간다.

const EPUB = path.join(__dirname, "..", "..", "seed", "bombom.epub");
const PASSWORD = "e2e-password-1";
const ANON_LINE = "#8E8E93";
const unique = (tag: string) => `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function signup(page: Page, startUrl = "/signup") {
  await page.goto(startUrl);
  await page.getByLabel("이메일").fill(unique("core"));
  await page.getByLabel(/비밀번호/).fill(PASSWORD);
  await page.getByRole("button", { name: "가입하기" }).click();
}

// epub.js는 구간마다 iframe을 새로 만든다. 지금 보이는 구간의 iframe을 찾는다.
async function sectionFrame(page: Page, section: number): Promise<Frame> {
  let found: Frame | null = null;
  await expect
    .poll(async () => {
      for (const f of page.frames()) {
        if (f === page.mainFrame()) continue;
        const heading = await f.locator("h2").first().textContent({ timeout: 200 }).catch(() => null);
        if (heading?.trim() === `구간 ${section}`) {
          found = f;
          return true;
        }
      }
      return false;
    }, { timeout: 15_000 })
    .toBe(true);
  return found!;
}

async function goToSection(page: Page, section: number) {
  await page.getByRole("button", { name: "목차" }).click();
  await page.getByRole("navigation", { name: "목차" }).getByRole("button", { name: `구간 ${section}` }).click();
  return sectionFrame(page, section);
}

// 화면에 패널이 따로 있으면(넓은 화면) 그대로, 아니면 "모임" 버튼으로 연다.
async function openPanel(page: Page) {
  const button = page.getByRole("button", { name: "모임", exact: true });
  if (await button.isVisible()) await button.click();
  return page.getByTestId("group-panel").filter({ visible: true });
}
async function closePanel(page: Page) {
  const close = page.getByRole("dialog", { name: "모임" }).getByRole("button", { name: "닫기" });
  if (await close.isVisible()) await close.click();
}

async function selectText(frame: Frame, from: number, to: number) {
  await frame.evaluate(
    ([a, b]) => {
      const text = document.querySelector("section p")!.firstChild!;
      const range = document.createRange();
      range.setStart(text, a);
      range.setEnd(text, b);
      const sel = document.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    },
    [from, to]
  );
}

type Note = { id: string; author: null | { nickname: string; noteFont: string } };
async function notesVia(page: Page, code: string): Promise<Note[]> {
  const res = await page.request.get(`/api/groups/${code}/highlights`);
  expect(res.status()).toBe(200);
  return (await res.json()).highlights;
}

const mark = (page: Page, id: string) => page.locator(`[data-highlight-ids*="${id}"]`);

test("메모는 읽은 만큼만 보이고, 나간 멤버의 메모는 이름 없는 회색으로 남는다", async ({ browser }) => {
  test.setTimeout(120_000);
  const viewport = test.info().project.use.viewport!;
  const hostCtx = await browser.newContext({ viewport });
  const memberCtx = await browser.newContext({ viewport });
  const b = await hostCtx.newPage();
  const a = await memberCtx.newPage();

  // 1) B: 가입 → 모임 만들기 → 읽기 시작
  await signup(b);
  await expect(b).toHaveURL(/\/library$/);
  await b.getByRole("link", { name: "새 모임 만들기" }).click();
  await expectLayoutRules(b);
  await b.getByTestId("epub-input").setInputFiles(EPUB);
  await expect(b.getByRole("button", { name: "봄·봄" })).toBeVisible();
  await b.getByLabel("이 모임에서 쓸 내 닉네임").fill("점순");
  await b.getByRole("button", { name: "모임 만들기" }).click();
  await expect(b).toHaveURL(/\/session\/[A-Z0-9]{6}$/);
  const code = b.url().split("/").pop()!;
  await sectionFrame(b, 1);
  await expectLayoutRules(b);

  let panel = await openPanel(b);
  await expectLayoutRules(b);
  await panel.getByRole("button", { name: "읽기 시작" }).click();
  await b.getByRole("dialog", { name: "읽기를 시작할까요?" }).getByRole("button", { name: "읽기 시작" }).click();
  await expect(panel.getByText("읽는 중")).toBeVisible();
  await closePanel(b);

  // 2) A: 초대 링크 → 로그인 화면 → 회원가입 → 참가 화면으로 돌아와 참가
  await a.goto(`/join/${code}`);
  await expect(a).toHaveURL(new RegExp(`/login\\?next=%2Fjoin%2F${code}$`));
  await a.getByRole("link", { name: "회원가입" }).click();
  await expect(a).toHaveURL(new RegExp(`/signup\\?next=%2Fjoin%2F${code}$`));
  await a.getByLabel("이메일").fill(unique("member"));
  await a.getByLabel(/비밀번호/).fill(PASSWORD);
  await a.getByRole("button", { name: "가입하기" }).click();
  await expect(a).toHaveURL(new RegExp(`/join/${code}$`));
  await expectLayoutRules(a);
  await a.getByLabel("이 모임에서 쓸 내 닉네임").fill("덕돌");
  await a.getByRole("button", { name: "참가하기" }).click();
  await expect(a).toHaveURL(new RegExp(`/session/${code}$`));
  expect((await a.request.patch("/api/auth/me", { data: { noteFont: "nanum-pen" } })).status()).toBe(200);

  // 3) A: 3구간 첫 문단에 밑줄과 메모
  const a3 = await goToSection(a, 3);
  await selectText(a3, 0, 12);
  await a.getByRole("button", { name: "메모 남기기" }).click();
  await a.getByRole("textbox", { name: "메모" }).fill("여기서 웃었다");
  await a.getByRole("button", { name: "밑줄 긋기" }).click();
  await expect(a.getByRole("dialog", { name: "메모 남기기" })).toBeHidden();
  const [note] = await notesVia(a, code);
  expect(note.author).toMatchObject({ nickname: "덕돌", noteFont: "nanum-pen" });
  await expect(mark(a, note.id)).toHaveCount(1);

  // 4) B는 아직 1구간: 응답에도 화면에도 없다
  await sectionFrame(b, 1);
  await expect.poll(async () => (await b.request.get(`/api/groups/${code}`)).json().then((r) => r.group.me.furthestCfi)).not.toBeNull();
  expect(await notesVia(b, code)).toEqual([]);
  await expect(mark(b, note.id)).toHaveCount(0);

  // 5) B가 3구간까지 읽으면 나타난다. 메모는 A의 글씨체(펜글씨)로 보인다
  await goToSection(b, 3);
  await expect.poll(async () => (await notesVia(b, code)).map((n) => n.id)).toEqual([note.id]);
  await expect(mark(b, note.id)).toHaveCount(1);
  // 위치 색인이 끝나면 진행률이 0이 아니게 보이고 서버에도 저장된다
  await expect(b.getByTestId("location")).not.toHaveText(/ 0%$/);
  await expect.poll(async () => (await b.request.get(`/api/groups/${code}`)).json().then((r) => r.group.me.percentage)).toBeGreaterThan(0);
  // 밑줄만 그린다: 클릭 영역 사각형에 테두리가 없다
  for (const stroke of await mark(b, note.id).locator("rect").evaluateAll((els) => els.map((el) => getComputedStyle(el).stroke))) {
    expect(stroke).toBe("none");
  }
  await mark(b, note.id).dispatchEvent("click");
  const entry = b.getByTestId("note-entry");
  // 인용문은 따옴표와 회색 글자로만 구분한다(왼쪽 색 세로줄 없음)
  expect(await entry.getByTestId("note-quote").evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe("0px");
  await expect(entry.getByTestId("note-author")).toContainText("덕돌");
  await expect(entry.getByTestId("note-text")).toHaveText("여기서 웃었다");
  expect(await entry.getByTestId("note-text").evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Nanum Pen Script");
  await b.getByRole("button", { name: "닫기" }).click();

  // 6) A가 모임을 나간다(확인 창에 내 메모 수)
  panel = await openPanel(a);
  await panel.getByRole("button", { name: "모임 나가기" }).click();
  const leaveDialog = a.getByRole("dialog", { name: "모임을 나갈까요?" });
  await expect(leaveDialog).toContainText("내 밑줄과 메모 1개는 이름 없이 회색으로 남고");
  await leaveDialog.getByRole("button", { name: "나가기" }).click();
  await expect(a).toHaveURL(/\/library$/);

  // 7) B 새로고침: 회색 밑줄, 이름 대신 "나간 멤버", 기본 글씨체. 응답에도 작성자 정보가 없다
  for (let i = 0; i < 2; i++) {
    await b.reload();
    await sectionFrame(b, 3);
    await expect(mark(b, note.id)).toHaveCount(1);
    await expect(mark(b, note.id).locator("line").first()).toHaveAttribute("stroke", ANON_LINE);
    for (const stroke of await mark(b, note.id).locator("rect").evaluateAll((els) => els.map((el) => getComputedStyle(el).stroke))) {
      expect(stroke).toBe("none");
    }
    const [anon] = await notesVia(b, code);
    expect(anon.author).toBeNull();
    expect(JSON.stringify(anon)).not.toContain("nanum-pen");

    await mark(b, note.id).dispatchEvent("click");
    const e = b.getByTestId("note-entry");
    await expect(e).toHaveAttribute("data-anonymous", "true");
    await expect(e.getByTestId("note-author")).toContainText("나간 멤버");
    await expect(e.getByTestId("note-author")).not.toContainText("덕돌");
    expect(await e.getByTestId("note-author").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(99, 99, 102)");
    expect(await e.getByTestId("note-text").evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?Gaegu/);
    await expect(e.getByRole("button", { name: "고치기" })).toHaveCount(0);
    await b.getByRole("button", { name: "닫기" }).click();
  }

  // 8) B가 완독 처리하면 상태가 바뀌고, 새 메모는 이유와 함께 막힌다
  panel = await openPanel(b);
  await panel.getByRole("button", { name: "완독 처리" }).click();
  await b.getByRole("dialog", { name: "완독 처리할까요?" }).getByRole("button", { name: "완독 처리" }).click();
  await expect(panel.getByText("완독한 모임이에요. 메모는 읽기만 할 수 있어요.")).toBeVisible();
  await closePanel(b);
  await expect(b.locator("header [data-status]")).toHaveText("완독");
  await selectText(await sectionFrame(b, 3), 20, 30);
  await expect(b.getByRole("status")).toHaveText("완독한 모임에는 메모를 남길 수 없어요.");

  await b.screenshot({ path: `test-results/screens/reading-${test.info().project.name}.png` });

  // 서재의 모임 링크는 모임 이름, 책 제목, 상태, 진행률로 읽힌다
  await b.goto("/library");
  await expect(b.getByRole("link", { name: /^봄·봄, 책 봄·봄, 완독, 내 진행 \d+%$/ })).toBeVisible();
  await hostCtx.close();
  await memberCtx.close();
});
