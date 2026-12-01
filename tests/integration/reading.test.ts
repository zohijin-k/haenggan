import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH as mePATCH } from "@/app/api/auth/me/route";
import { DELETE as leaveDELETE, PATCH as memberPATCH } from "@/app/api/groups/[code]/members/me/route";
import { DELETE as hlDELETE, PATCH as hlPATCH } from "@/app/api/groups/[code]/highlights/[id]/route";
import { getDb } from "@/server/db/client";
import { highlights, memberships, readingProgress } from "@/server/db/schema";
import { leaveGroup } from "@/server/services/members";
import {
  COLORS,
  at,
  body,
  createGroupAs,
  groupState,
  join,
  joinAs,
  listHighlights,
  postHighlight,
  putProgress,
  range,
  request,
  setStatus,
  signupAs,
  startReading,
  writeHighlight,
} from "./helpers";

const ctx = (code: string, id?: string) => ({ params: { code, id: id ?? "" } });
const leave = (cookie: string, code: string) => leaveDELETE(request("DELETE", `/api/groups/${code}/members/me`, { cookie }), ctx(code));
const patchMember = (cookie: string, code: string, b: unknown) =>
  memberPATCH(request("PATCH", `/api/groups/${code}/members/me`, { cookie, body: b }), ctx(code));
const editNote = (cookie: string, code: string, id: string, note: unknown) =>
  hlPATCH(request("PATCH", `/api/groups/${code}/highlights/${id}`, { cookie, body: { note } }), ctx(code, id));
const removeNote = (cookie: string, code: string, id: string) =>
  hlDELETE(request("DELETE", `/api/groups/${code}/highlights/${id}`, { cookie }), ctx(code, id));
const setFont = (cookie: string, noteFont: string) => mePATCH(request("PATCH", "/api/auth/me", { cookie, body: { noteFont } }));

async function visibleNotes(cookie: string, code: string) {
  const res = await listHighlights(cookie, code);
  expect(res.status).toBe(200);
  return (await body(res)).highlights as Array<Record<string, any>>;
}

// 방장 + 멤버 두 명(A, B)이 있는 읽는 중인 모임
async function readingGroup() {
  const host = await signupAs("host@example.com");
  const a = await signupAs("a@example.com");
  const b = await signupAs("b@example.com");
  const code = await createGroupAs(host.cookie, { color: COLORS[0] });
  await joinAs(a.cookie, code, "A", COLORS[1]);
  await joinAs(b.cookie, code, "B", COLORS[2]);
  await startReading(host.cookie, code);
  return { host, a, b, code };
}

describe("진행 위치는 서버에서 앞으로만 갱신한다", () => {
  it("앞으로 가면 저장, 뒤로 가거나 같으면 무시(오류 아님)", async () => {
    const { a, code } = await readingGroup();
    expect(await body(await putProgress(a.cookie, code, at(3), 0.5))).toEqual({ advanced: true, furthestCfi: at(3), percentage: 0.5 });
    const back = await putProgress(a.cookie, code, at(1), 0.1);
    expect(back.status).toBe(200);
    expect(await body(back)).toEqual({ advanced: false, furthestCfi: at(3), percentage: 0.5 });
    expect((await body(await putProgress(a.cookie, code, at(3), 0.5))).advanced).toBe(false);
    expect((await body(await groupState(a.cookie, code))).group.me).toMatchObject({ furthestCfi: at(3), percentage: 0.5 });
  });

  it("위치가 앞으로 가도 진행률은 줄어들지 않는다(위치 색인 전 0이 와도)", async () => {
    const { a, code } = await readingGroup();
    await putProgress(a.cookie, code, at(2), 0.4);
    expect(await body(await putProgress(a.cookie, code, at(3), 0))).toEqual({ advanced: true, furthestCfi: at(3), percentage: 0.4 });
  });

  it("같은 위치에서 진행률만 새로 계산되면 진행률만 올리고, 뒤로 간 위치의 진행률은 무시한다", async () => {
    const { a, code } = await readingGroup();
    await putProgress(a.cookie, code, at(2), 0);
    expect(await body(await putProgress(a.cookie, code, at(2), 0.3))).toEqual({ advanced: false, furthestCfi: at(2), percentage: 0.3 });
    expect(await body(await putProgress(a.cookie, code, at(1), 0.9))).toEqual({ advanced: false, furthestCfi: at(2), percentage: 0.3 });
    expect(await body(await putProgress(a.cookie, code, at(2), 0.1))).toEqual({ advanced: false, furthestCfi: at(2), percentage: 0.3 });
  });

  it("같은 사람이 동시에 보내도 가장 먼 위치가 남는다", async () => {
    const { a, code } = await readingGroup();
    await Promise.all([1, 4, 2, 5, 3].map((s) => putProgress(a.cookie, code, at(s), s / 10)));
    expect((await body(await groupState(a.cookie, code))).group.me.furthestCfi).toBe(at(5));
  });

  it.each([
    ["CFI 형식이 아님", "garbage", "CFI_INVALID"],
    ["빈 문자열", "", "CFI_INVALID"],
    ["책 범위 밖(spine 7번째)", "epubcfi(/6/14!/4/2/4/1:0)", "CFI_OUT_OF_BOOK"],
    ["spine이 아닌 경로", "epubcfi(/4/2!/4/2/4/1:0)", "CFI_OUT_OF_BOOK"],
  ])("잘못된 위치는 400: %s", async (_, cfi, code_) => {
    const { a, code } = await readingGroup();
    const res = await putProgress(a.cookie, code, cfi);
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe(code_);
  });

  it("진행률이 0~1 밖이면 400, 비멤버는 404", async () => {
    const { a, code } = await readingGroup();
    expect((await putProgress(a.cookie, code, at(1), 1.5)).status).toBe(400);
    const stranger = await signupAs("s@example.com");
    expect((await putProgress(stranger.cookie, code, at(1))).status).toBe(404);
  });

  it("남의 진행 위치는 %만 보이고 CFI는 보이지 않는다", async () => {
    const { a, b, code } = await readingGroup();
    await putProgress(a.cookie, code, at(4), 0.7);
    const state = (await body(await groupState(b.cookie, code))).group;
    const aView = state.members.find((m: { nickname: string }) => m.nickname === "A");
    expect(aView).toEqual({ membershipId: expect.any(String), nickname: "A", color: COLORS[1], role: "MEMBER", percentage: 0.7, isMe: false });
    expect(JSON.stringify(state)).not.toContain(at(4));
  });
});

describe("스포일러 방지: 서버가 걸러서 내려준다", () => {
  it("A가 3구간에 쓴 메모는 1구간까지 읽은 B에게 없고, B가 3구간까지 읽으면 나타난다", async () => {
    const { a, b, code } = await readingGroup();
    const note = await writeHighlight(a.cookie, code, 3, "여기서 웃었다");

    await putProgress(b.cookie, code, at(1));
    expect(await visibleNotes(b.cookie, code)).toEqual([]);

    await putProgress(b.cookie, code, at(3, 1, 5)); // 밑줄은 /1:0~/1:10, 아직 끝(10)까지 안 읽음
    expect(await visibleNotes(b.cookie, code)).toEqual([]);

    await putProgress(b.cookie, code, at(3, 1, 10)); // 끝과 정확히 같은 위치
    const seen = await visibleNotes(b.cookie, code);
    expect(seen.map((h) => h.id)).toEqual([note.id]);
    expect(seen[0]).toMatchObject({ note: "여기서 웃었다", author: { nickname: "A", color: COLORS[1], isMe: false } });
  });

  it("아무것도 안 읽은 사람에게는 남의 메모가 하나도 없다", async () => {
    const { a, b, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 1);
    expect(await visibleNotes(b.cookie, code)).toEqual([]);
  });

  it("내 메모는 진행 위치와 관계없이 전부 받는다", async () => {
    const { a, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 4);
    const mine = await visibleNotes(a.cookie, code);
    expect(mine).toHaveLength(1);
    expect(mine[0].author.isMe).toBe(true);
  });

  it("응답에 작성자의 글씨체가 들어 있다: A가 펜글씨로 바꾸면 B가 받는 A 메모의 noteFont가 nanum-pen", async () => {
    const { a, b, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 1);
    await putProgress(b.cookie, code, at(2));
    expect((await visibleNotes(b.cookie, code))[0].author.noteFont).toBe("gaegu");
    expect((await setFont(a.cookie, "nanum-pen")).status).toBe(200);
    expect((await visibleNotes(b.cookie, code))[0].author.noteFont).toBe("nanum-pen");
  });
});

describe("밑줄·메모 쓰기 규칙", () => {
  it("모집 중에는 409", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await putProgress(host.cookie, code, at(2));
    const res = await postHighlight(host.cookie, code, { cfiRange: range(1), selectedText: "문장" });
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({ code: "GROUP_NOT_READING", message: "읽기 시작 전에는 메모를 남길 수 없어요." });
  });

  it("내가 아직 읽지 않은 위치에는 409", async () => {
    const { a, code } = await readingGroup();
    await putProgress(a.cookie, code, at(1));
    const res = await postHighlight(a.cookie, code, { cfiRange: range(2), selectedText: "문장" });
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({ code: "BEYOND_PROGRESS", message: "아직 읽지 않은 위치에는 메모를 남길 수 없어요." });
  });

  it("완독 후에는 새 메모·수정·삭제 모두 409", async () => {
    const { host, a, code } = await readingGroup();
    const mine = await writeHighlight(a.cookie, code, 1);
    expect((await setStatus(host.cookie, code, "FINISHED", 1)).status).toBe(200);

    const create = await postHighlight(a.cookie, code, { cfiRange: range(1, 2), selectedText: "문장" });
    expect(create.status).toBe(409);
    expect((await body(create)).error.message).toBe("완독한 모임에는 메모를 남길 수 없어요.");
    expect((await editNote(a.cookie, code, mine.id, "고침")).status).toBe(409);
    expect((await removeNote(a.cookie, code, mine.id)).status).toBe(409);
  });

  it.each([
    ["CFI 형식 오류", { cfiRange: "nope", selectedText: "x" }, "CFI_INVALID"],
    ["문장 없음", { cfiRange: range(1), selectedText: "  " }, "SELECTED_TEXT_REQUIRED"],
    ["메모 1000자 초과", { cfiRange: range(1), selectedText: "x", note: "가".repeat(1001) }, "NOTE_TOO_LONG"],
  ])("입력 오류는 400: %s", async (_, b, code_) => {
    const { a, code } = await readingGroup();
    await putProgress(a.cookie, code, at(2));
    const res = await postHighlight(a.cookie, code, b);
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe(code_);
  });

  it("비멤버는 메모를 쓰거나 볼 수 없다(404)", async () => {
    const { code } = await readingGroup();
    const stranger = await signupAs("s@example.com");
    expect((await postHighlight(stranger.cookie, code, { cfiRange: range(1), selectedText: "x" })).status).toBe(404);
    expect((await listHighlights(stranger.cookie, code)).status).toBe(404);
  });
});

describe("메모 수정·삭제는 작성자만", () => {
  it("작성자는 고치고 지울 수 있다", async () => {
    const { a, code } = await readingGroup();
    const h = await writeHighlight(a.cookie, code, 1, "처음");
    const res = await editNote(a.cookie, code, h.id, "  고친 메모 ");
    expect(res.status).toBe(200);
    expect((await body(res)).highlight).toMatchObject({ id: h.id, note: "고친 메모" });
    expect((await removeNote(a.cookie, code, h.id)).status).toBe(204);
    expect(await visibleNotes(a.cookie, code)).toEqual([]);
  });

  it("남의 메모는 403(방장이어도), 비멤버는 404, 없는 메모는 404", async () => {
    const { host, a, code } = await readingGroup();
    const h = await writeHighlight(a.cookie, code, 1);
    const res = await editNote(host.cookie, code, h.id, "방장이 고침");
    expect(res.status).toBe(403);
    expect((await body(res)).error).toEqual({ code: "NOT_AUTHOR", message: "내가 쓴 메모만 고치거나 지울 수 있어요." });
    expect((await removeNote(host.cookie, code, h.id)).status).toBe(403);

    const stranger = await signupAs("s@example.com");
    expect((await editNote(stranger.cookie, code, h.id, "x")).status).toBe(404);
    expect((await removeNote(a.cookie, code, "00000000-0000-0000-0000-000000000000")).status).toBe(404);
    expect((await removeNote(a.cookie, code, "not-a-uuid")).status).toBe(404);
  });
});

describe("내 닉네임·색 바꾸기", () => {
  it("비어 있는 색과 닉네임으로 바꿀 수 있고, 남이 쓰는 색·닉네임은 409, 완독 후에는 409", async () => {
    const { host, a, code } = await readingGroup();
    expect((await body(await patchMember(a.cookie, code, { nickname: "새이름", color: COLORS[5] }))).membership).toEqual({
      nickname: "새이름",
      color: COLORS[5],
    });
    expect((await body(await patchMember(a.cookie, code, { color: COLORS[0] }))).error.code).toBe("COLOR_TAKEN");
    expect((await body(await patchMember(a.cookie, code, { nickname: "B" }))).error.code).toBe("NICKNAME_TAKEN");
    expect((await patchMember(a.cookie, code, { color: "#123456" })).status).toBe(400);
    await setStatus(host.cookie, code, "FINISHED", 1);
    expect((await patchMember(a.cookie, code, { nickname: "완독후" })).status).toBe(409);
  });
});

describe("나가기: 멤버십은 지우고 밑줄은 익명으로 남긴다", () => {
  it("나간 사람의 메모는 다른 멤버에게 author:null로 보이고 작성자 정보·글씨체 키가 없다", async () => {
    const { a, b, code } = await readingGroup();
    await setFont(a.cookie, "nanum-pen");
    await writeHighlight(a.cookie, code, 1, "A의 메모");
    await putProgress(b.cookie, code, at(2));

    const res = await leave(a.cookie, code);
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ anonymizedHighlights: 1 });

    const [seen] = await visibleNotes(b.cookie, code);
    expect(seen.author).toBeNull();
    expect(seen.note).toBe("A의 메모");
    const text = JSON.stringify(seen);
    for (const leak of ["nanum-pen", "noteFont", "membershipId", COLORS[1], "\"A\""]) expect(text).not.toContain(leak);
  });

  it("나간 두 사람의 밑줄은 응답에서 구분되지 않는다", async () => {
    const { a, b, host, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 1, "첫째");
    await putProgress(b.cookie, code, at(1, 3));
    await postHighlight(b.cookie, code, { cfiRange: range(1, 2), selectedText: "둘째 문장", note: "둘째" });
    await leave(a.cookie, code);
    await leave(b.cookie, code);

    await putProgress(host.cookie, code, at(5));
    const seen = await visibleNotes(host.cookie, code);
    expect(seen).toHaveLength(2);
    expect(seen.every((h) => h.author === null)).toBe(true);
    expect(Object.keys(seen[0]).sort()).toEqual(Object.keys(seen[1]).sort());
    expect(Object.keys(seen[0]).sort()).toEqual(
      ["author", "chapterHref", "createdAt", "cfiRange", "id", "note", "selectedText", "updatedAt"].sort()
    );
  });

  it("익명 밑줄도 스포일러 규칙을 따른다", async () => {
    const { a, b, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 4);
    await leave(a.cookie, code);
    await putProgress(b.cookie, code, at(2));
    expect(await visibleNotes(b.cookie, code)).toEqual([]);
    await putProgress(b.cookie, code, at(4, 2));
    expect((await visibleNotes(b.cookie, code)).map((h) => h.author)).toEqual([null]);
  });

  it("익명 밑줄은 누구도 고치거나 지울 수 없다(403)", async () => {
    const { host, a, code } = await readingGroup();
    const h = await writeHighlight(a.cookie, code, 1);
    await leave(a.cookie, code);
    for (const res of [await editNote(host.cookie, code, h.id, "x"), await removeNote(host.cookie, code, h.id)]) {
      expect(res.status).toBe(403);
      expect((await body(res)).error).toEqual({ code: "ANONYMOUS_HIGHLIGHT", message: "나간 멤버의 메모는 고치거나 지울 수 없어요." });
    }
  });

  it("방장은 나갈 수 없다(403), 완독 후에는 나갈 수 없다(409)", async () => {
    const { host, a, code } = await readingGroup();
    const hostRes = await leave(host.cookie, code);
    expect(hostRes.status).toBe(403);
    expect((await body(hostRes)).error.message).toBe("방장은 모임을 나갈 수 없어요.");
    await setStatus(host.cookie, code, "FINISHED", 1);
    const done = await leave(a.cookie, code);
    expect(done.status).toBe(409);
    expect((await body(done)).error.message).toBe("완독한 모임은 나갈 수 없어요.");
  });

  it("나가는 도중 실패하면 진행 위치·멤버십·밑줄 작성자가 모두 그대로다", async () => {
    const { a, code } = await readingGroup();
    const h = await writeHighlight(a.cookie, code, 1);
    const db = getDb();
    await expect(
      leaveGroup(db, a.user.id, code, {
        afterProgressDeleted: () => {
          throw new Error("나가기 도중 실패(테스트)");
        },
      })
    ).rejects.toThrow("나가기 도중 실패");

    const [m] = await db.select().from(memberships).where(eq(memberships.userId, a.user.id));
    expect(m).toBeDefined();
    const [{ n }] = await db.select({ n: count() }).from(readingProgress).where(eq(readingProgress.membershipId, m.id));
    expect(n).toBe(1);
    const [row] = await db.select().from(highlights).where(eq(highlights.id, h.id));
    expect(row.membershipId).toBe(m.id);
  });

  it("다시 참가하면 새 멤버이고, 예전 밑줄은 돌아오지 않는다", async () => {
    const { a, code } = await readingGroup();
    await writeHighlight(a.cookie, code, 1);
    await leave(a.cookie, code);
    expect((await join(a.cookie, code, { nickname: "돌아옴", color: COLORS[1] })).status).toBe(201);
    await putProgress(a.cookie, code, at(2));
    const seen = await visibleNotes(a.cookie, code);
    expect(seen).toHaveLength(1);
    expect(seen[0].author).toBeNull();
  });

  it("나간 사람은 그 모임을 볼 수 없다(404)", async () => {
    const { a, code } = await readingGroup();
    await leave(a.cookie, code);
    expect((await groupState(a.cookie, code)).status).toBe(404);
  });
});
