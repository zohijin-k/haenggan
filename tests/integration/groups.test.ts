import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST as groupsPOST } from "@/app/api/groups/route";
import { GET as previewGET } from "@/app/api/groups/by-code/[code]/route";
import { DELETE as groupDELETE, PATCH as groupPATCH } from "@/app/api/groups/[code]/route";
import { GET as bookGET } from "@/app/api/groups/[code]/book/route";
import { GET as coverGET } from "@/app/api/groups/[code]/cover/route";
import { getDb } from "@/server/db/client";
import { books, groups, memberships, readingProgress } from "@/server/db/schema";
import { fileStorage, type BookStorage } from "@/server/storage";
import { createGroup } from "@/server/services/groups";
import {
  BOMBOM,
  COLORS,
  body,
  createGroupAs,
  formRequest,
  groupState,
  join,
  joinAs,
  listGroups,
  multipart,
  request,
  setStatus,
  signupAs,
  startReading,
  writeHighlight,
} from "./helpers";

const ctx = (code: string) => ({ params: { code } });
const preview = (cookie: string, code: string) => previewGET(request("GET", `/api/groups/by-code/${code}`, { cookie }), ctx(code));

async function rowCounts() {
  const db = getDb();
  const [[b], [g], [m], [p]] = await Promise.all([
    db.select({ n: count() }).from(books),
    db.select({ n: count() }).from(groups),
    db.select({ n: count() }).from(memberships),
    db.select({ n: count() }).from(readingProgress),
  ]);
  return { books: b.n, groups: g.n, memberships: m.n, progress: p.n };
}

function filesIn(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

describe("모임 만들기", () => {
  it("EPUB을 올리면 책·모임·방장·진행 위치가 만들어지고 초대 코드를 준다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie, { nickname: "점순", color: COLORS[2], name: "  봄봄 함께 " });
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);

    const state = (await body(await groupState(host.cookie, code))).group;
    expect(state).toMatchObject({
      code,
      name: "봄봄 함께",
      status: "RECRUITING",
      version: 0,
      capacity: 6,
      book: { title: "봄·봄", author: "김유정", hasCover: false, spineCount: 6 },
      me: { role: "HOST", nickname: "점순", color: COLORS[2], furthestCfi: null, percentage: 0 },
    });
    expect(await rowCounts()).toEqual({ books: 1, groups: 1, memberships: 1, progress: 1 });

    const list = (await body(await listGroups(host.cookie))).groups;
    expect(list).toEqual([
      expect.objectContaining({ code, status: "RECRUITING", role: "HOST", bookTitle: "봄·봄", memberCount: 1 }),
    ]);
  });

  it("모임 이름을 비우면 책 제목을 쓴다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie, { name: "" });
    expect((await body(await groupState(host.cookie, code))).group.name).toBe("봄·봄");
  });

  it.each([
    ["EPUB이 아닌 파일", { data: new TextEncoder().encode("not a zip") }, 400, "EPUB_INVALID"],
    ["닉네임 없음", { nickname: " " }, 400, "NICKNAME_INVALID"],
    ["팔레트 밖의 색", { color: "#000000" }, 400, "COLOR_INVALID"],
  ])("잘못된 입력은 거절하고 아무것도 남기지 않는다: %s", async (_, opts, status, code) => {
    const host = await signupAs("host@example.com");
    const { nickname = "방장", color = COLORS[0], data = BOMBOM } = opts as { nickname?: string; color?: string; data?: Uint8Array };
    const res = await groupsPOST(
      formRequest("/api/groups", multipart({ nickname, color, name: "x" }, { name: "b.epub", data }), host.cookie)
    );
    expect(res.status).toBe(status);
    expect((await body(res)).error.code).toBe(code);
    expect(await rowCounts()).toEqual({ books: 0, groups: 0, memberships: 0, progress: 0 });
  });

  it("파일이 없으면 400, 로그인 안 했으면 401", async () => {
    const host = await signupAs("host@example.com");
    const noFile = await groupsPOST(formRequest("/api/groups", multipart({ nickname: "a" }), host.cookie));
    expect(noFile.status).toBe(400);
    const anon = await groupsPOST(formRequest("/api/groups", multipart({ nickname: "a" }, { name: "b.epub", data: BOMBOM })));
    expect(anon.status).toBe(401);
  });

  describe("실패하면 전부 되돌린다", () => {
    const failingWrite: BookStorage = {
      write: async () => {
        throw new Error("디스크 쓰기 실패(테스트)");
      },
      remove: async () => undefined,
      open: async () => null,
    };

    it("파일 쓰기가 실패하면 DB를 롤백한다", async () => {
      const host = await signupAs("host@example.com");
      await expect(createGroup(getDb(), failingWrite, host.user.id, { file: BOMBOM, nickname: "방장" })).rejects.toThrow(
        "디스크 쓰기 실패"
      );
      expect(await rowCounts()).toEqual({ books: 0, groups: 0, memberships: 0, progress: 0 });
    });

    it("파일을 쓴 뒤 DB가 실패하면 DB를 롤백하고 쓴 파일을 지운다", async () => {
      const host = await signupAs("host@example.com");
      const dir = mkdtempSync(path.join(tmpdir(), "haenggan-rollback-"));
      const storage = fileStorage(dir);
      let filesBeforeFailure: string[] = [];
      await expect(
        createGroup(getDb(), storage, host.user.id, { file: BOMBOM, nickname: "방장" }, {
          afterFilesWritten: () => {
            filesBeforeFailure = filesIn(dir);
            throw new Error("커밋 직전 DB 실패(테스트)");
          },
        })
      ).rejects.toThrow("커밋 직전 DB 실패");
      expect(filesBeforeFailure).toHaveLength(1); // 실패 직전에는 파일이 있었다
      expect(filesIn(dir)).toEqual([]); // 정리되었다
      expect(await rowCounts()).toEqual({ books: 0, groups: 0, memberships: 0, progress: 0 });
    });
  });
});

describe("모임 조회 권한", () => {
  it("비멤버는 모임 상태·책 파일을 볼 수 없다(404)", async () => {
    const host = await signupAs("host@example.com");
    const stranger = await signupAs("stranger@example.com");
    const code = await createGroupAs(host.cookie);

    const res = await groupState(stranger.cookie, code);
    expect(res.status).toBe(404);
    expect((await body(res)).error).toEqual({ code: "GROUP_NOT_FOUND", message: "모임을 찾을 수 없어요." });
    expect((await bookGET(request("GET", `/api/groups/${code}/book`, { cookie: stranger.cookie }), ctx(code))).status).toBe(404);
  });

  it("없는 코드와 형식이 틀린 코드도 같은 404", async () => {
    const host = await signupAs("host@example.com");
    for (const code of ["ZZZZZZ", "abc", "ABC10O", "../etc"]) {
      expect((await groupState(host.cookie, code)).status).toBe(404);
      expect((await preview(host.cookie, code)).status).toBe(404);
    }
  });

  it("멤버는 책 파일을 받을 수 있고, 올린 파일과 같다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    const res = await bookGET(request("GET", `/api/groups/${code}/book`, { cookie: host.cookie }), ctx(code));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/epub+zip");
    expect(res.headers.get("cache-control")).toContain("private");
    expect(Buffer.from(await res.arrayBuffer()).equals(BOMBOM)).toBe(true);
    // 「봄·봄」에는 표지가 없다
    expect((await coverGET(request("GET", `/api/groups/${code}/cover`, { cookie: host.cookie }), ctx(code))).status).toBe(404);
  });

  it("로그인한 사람은 코드로 참가 미리보기를 볼 수 있다", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie, { color: COLORS[3] });
    const res = await preview(guest.cookie, code.toLowerCase());
    expect((await body(res)).group).toEqual({
      code,
      name: "봄봄 읽기",
      status: "RECRUITING",
      bookTitle: "봄·봄",
      bookAuthor: "김유정",
      memberCount: 1,
      capacity: 6,
      takenColors: [COLORS[3]],
      isMember: false,
    });
  });
});

describe("참가", () => {
  it("참가하면 멤버와 진행 위치가 생긴다", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie, { color: COLORS[0] });
    const m = await joinAs(guest.cookie, code, "덕돌", COLORS[1]);
    expect(m.color).toBe(COLORS[1]);
    const state = (await body(await groupState(guest.cookie, code))).group;
    expect(state.members.map((x: { nickname: string }) => x.nickname)).toEqual(["방장", "덕돌"]);
    expect(state.me).toMatchObject({ role: "MEMBER", furthestCfi: null });
  });

  it("색을 고르지 않으면 비어 있는 첫 색을 준다", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie, { color: COLORS[0] });
    expect((await joinAs(guest.cookie, code, "덕돌")).color).toBe(COLORS[1]);
  });

  it.each([
    ["잘못된 코드", "ZZZZZZ", {}, 404, "GROUP_NOT_FOUND"],
    ["이미 쓰는 색", null, { color: "HOST_COLOR" }, 409, "COLOR_TAKEN"],
    ["이미 쓰는 닉네임", null, { nickname: "방장" }, 409, "NICKNAME_TAKEN"],
    ["빈 닉네임", null, { nickname: "" }, 400, "NICKNAME_INVALID"],
  ])("거절: %s", async (_, codeOverride, override, status, errCode) => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie, { color: COLORS[0] });
    const b = { nickname: "덕돌", ...override } as Record<string, unknown>;
    if (b.color === "HOST_COLOR") b.color = COLORS[0];
    const res = await join(guest.cookie, codeOverride ?? code, b);
    expect(res.status).toBe(status);
    expect((await body(res)).error.code).toBe(errCode);
  });

  it("같은 모임에 두 번 참가하면 409", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    const again = await join(host.cookie, code, { nickname: "또" });
    expect(again.status).toBe(409);
    expect((await body(again)).error).toEqual({ code: "ALREADY_MEMBER", message: "이미 참가한 모임이에요." });
  });

  it("6명이 차면 7번째는 '모임 인원이 가득 찼어요(6/6)'", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    for (let i = 1; i <= 5; i++) await joinAs((await signupAs(`m${i}@example.com`)).cookie, code, `멤버${i}`);
    const late = await signupAs("late@example.com");
    const res = await join(late.cookie, code, { nickname: "늦음" });
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({ code: "GROUP_FULL", message: "모임 인원이 가득 찼어요(6/6)." });
  });

  it("읽는 중에는 참가할 수 있고, 완독한 모임에는 참가할 수 없다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await startReading(host.cookie, code);
    await joinAs((await signupAs("a@example.com")).cookie, code, "읽는중참가");
    expect((await setStatus(host.cookie, code, "FINISHED", 1)).status).toBe(200);
    const res = await join((await signupAs("b@example.com")).cookie, code, { nickname: "늦음" });
    expect(res.status).toBe(409);
    expect((await body(res)).error.code).toBe("GROUP_FINISHED");
  });

  it("동시에 8명이 참가해도 정원 6명을 넘지 않고 색이 겹치지 않는다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    const guests = await Promise.all(Array.from({ length: 8 }, (_, i) => signupAs(`race${i}@example.com`)));
    const results = await Promise.all(guests.map((g, i) => join(g.cookie, code, { nickname: `동시${i}` })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 201, 201, 201, 409, 409, 409]);

    const rows = await getDb().select({ color: memberships.color }).from(memberships);
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((r) => r.color)).size).toBe(6);
  });

  it("같은 색을 동시에 고르면 한 명만 받는다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie, { color: COLORS[0] });
    const guests = await Promise.all(Array.from({ length: 3 }, (_, i) => signupAs(`same${i}@example.com`)));
    const results = await Promise.all(guests.map((g, i) => join(g.cookie, code, { nickname: `같은색${i}`, color: COLORS[5] })));
    const codes = await Promise.all(results.map(async (r) => (r.status === 201 ? "OK" : (await body(r)).error.code)));
    expect(codes.sort()).toEqual(["COLOR_TAKEN", "COLOR_TAKEN", "OK"]);
  });
});

describe("상태 전이", () => {
  it("방장만 바꿀 수 있다(멤버는 403)", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie);
    await joinAs(guest.cookie, code, "손님");
    const res = await setStatus(guest.cookie, code, "READING", 0);
    expect(res.status).toBe(403);
    expect((await body(res)).error).toEqual({ code: "NOT_HOST", message: "방장만 할 수 있어요." });
  });

  it("모집 중 → 읽는 중 → 완독, version이 하나씩 오른다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    expect((await body(await setStatus(host.cookie, code, "READING", 0))).group).toEqual({ status: "READING", version: 1 });
    expect((await body(await setStatus(host.cookie, code, "FINISHED", 1))).group).toEqual({ status: "FINISHED", version: 2 });
    const [g] = await getDb().select().from(groups);
    expect(g.startedAt).not.toBeNull();
    expect(g.finishedAt).not.toBeNull();
  });

  it.each([
    ["모집 중에 바로 완독", [], "FINISHED", "읽기 시작 전에는 완독 처리할 수 없어요."],
    ["읽는 중에 다시 읽기 시작", ["READING"], "READING", "이미 읽는 중이에요."],
    ["읽는 중에서 모집 중으로", ["READING"], "RECRUITING", "모집 중으로 되돌릴 수 없어요."],
    ["완독에서 읽는 중으로", ["READING", "FINISHED"], "READING", "완독한 모임은 상태를 바꿀 수 없어요."],
  ])("허용되지 않은 전환은 409와 이유: %s", async (_, before, to, message) => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    let version = 0;
    for (const s of before) expect((await setStatus(host.cookie, code, s, version++)).status).toBe(200);
    const res = await setStatus(host.cookie, code, to, version);
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({ code: "INVALID_TRANSITION", message });
  });

  it("오래된 version으로 보내면 409(다른 곳에서 먼저 바뀜)", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await startReading(host.cookie, code);
    const res = await setStatus(host.cookie, code, "FINISHED", 0);
    expect(res.status).toBe(409);
    expect((await body(res)).error.code).toBe("VERSION_CONFLICT");
  });

  it("완독 처리를 동시에 두 번 보내도 한 번만 바뀐다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await startReading(host.cookie, code);
    const results = await Promise.all([setStatus(host.cookie, code, "FINISHED", 1), setStatus(host.cookie, code, "FINISHED", 1)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const [g] = await getDb().select().from(groups);
    expect(g).toMatchObject({ status: "FINISHED", version: 2 });
  });
});

describe("모임 이름 바꾸기", () => {
  const rename = (cookie: string, code: string, name: string, version: number) =>
    groupPATCH(request("PATCH", `/api/groups/${code}`, { cookie, body: { name, version } }), ctx(code));

  it("방장은 바꿀 수 있고, 멤버는 403, 완독 후에는 409, 오래된 version은 409", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie);
    await joinAs(guest.cookie, code, "손님");

    expect((await body(await rename(host.cookie, code, "새 이름", 0))).group).toEqual({ name: "새 이름", version: 1 });
    expect((await rename(guest.cookie, code, "멤버가", 1)).status).toBe(403);
    expect((await rename(host.cookie, code, "옛 version", 0)).status).toBe(409);
    await setStatus(host.cookie, code, "READING", 1);
    await setStatus(host.cookie, code, "FINISHED", 2);
    const done = await rename(host.cookie, code, "완독 후", 3);
    expect(done.status).toBe(409);
    expect((await body(done)).error.code).toBe("GROUP_FINISHED");
  });
});

describe("모임 삭제", () => {
  const del = (cookie: string, code: string) => groupDELETE(request("DELETE", `/api/groups/${code}`, { cookie }), ctx(code));

  it("방장은 모집 중인 모임을 지울 수 있고, 책 파일도 지워진다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    const before = filesIn(process.env.UPLOAD_DIR!).length;
    const res = await del(host.cookie, code);
    expect(res.status).toBe(204);
    expect(await rowCounts()).toEqual({ books: 0, groups: 0, memberships: 0, progress: 0 });
    expect(filesIn(process.env.UPLOAD_DIR!).length).toBe(before - 1);
  });

  it("멤버는 지울 수 없다(403)", async () => {
    const host = await signupAs("host@example.com");
    const guest = await signupAs("guest@example.com");
    const code = await createGroupAs(host.cookie);
    await joinAs(guest.cookie, code, "손님");
    expect((await del(guest.cookie, code)).status).toBe(403);
  });

  it("읽기를 시작했거나 메모가 있으면 409와 '완독 처리로 마무리' 안내", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await startReading(host.cookie, code);
    await writeHighlight(host.cookie, code, 1);
    const res = await del(host.cookie, code);
    expect(res.status).toBe(409);
    expect((await body(res)).error).toEqual({
      code: "GROUP_STARTED",
      message: "읽기를 시작한 모임은 지울 수 없어요. 완독 처리로 마무리해 주세요.",
    });
    expect((await rowCounts()).groups).toBe(1);
  });

  it("지운 모임은 비멤버와 같은 404가 된다", async () => {
    const host = await signupAs("host@example.com");
    const code = await createGroupAs(host.cookie);
    await del(host.cookie, code);
    expect((await groupState(host.cookie, code)).status).toBe(404);
    expect((await getDb().select().from(groups).where(eq(groups.inviteCode, code))).length).toBe(0);
  });
});
