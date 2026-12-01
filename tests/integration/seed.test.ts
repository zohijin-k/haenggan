import { count, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import { groups, highlights, memberships, users } from "@/server/db/schema";
import { SEED_GROUP_NAME, seed } from "@/server/seed";
import { POST as loginPOST } from "@/app/api/auth/login/route";
import { body, cookieOf, listHighlights, putProgress, request } from "./helpers";

const ENV = {
  SEED_HOST_EMAIL: "Host.Seed@example.com",
  SEED_HOST_PASSWORD: "host-seed-password",
  SEED_MEMBER_EMAIL: "member.seed@example.com",
  SEED_MEMBER_PASSWORD: "member-seed-password",
};

beforeEach(() => Object.assign(process.env, ENV));
afterEach(() => {
  for (const k of Object.keys(ENV)) delete process.env[k];
});

async function login(email: string, password: string) {
  const res = await loginPOST(request("POST", "/api/auth/login", { body: { email, password } }));
  expect(res.status).toBe(200);
  return cookieOf(res);
}

describe("시드", () => {
  it("방장·멤버 계정과 읽는 중인 예시 모임, 구간 1·3 메모를 만든다", async () => {
    const { code, created } = await seed(getDb());
    expect(created).toBe(true);
    const [g] = await getDb().select().from(groups).where(eq(groups.inviteCode, code));
    expect(g).toMatchObject({ name: SEED_GROUP_NAME, status: "READING" });
    const [{ n }] = await getDb().select({ n: count() }).from(memberships).where(eq(memberships.groupId, g.id));
    expect(n).toBe(2);

    // 방장으로 로그인하자마자: 자기 메모(구간 1)만 보이고 멤버의 구간 3 메모는 없다
    const host = await login(ENV.SEED_HOST_EMAIL, ENV.SEED_HOST_PASSWORD);
    const hostSees = (await body(await listHighlights(host, code))).highlights;
    expect(hostSees.map((h: { author: { nickname: string } }) => h.author.nickname)).toEqual(["점순"]);

    // 방장이 구간 3까지 읽으면 멤버 메모가 나타난다
    await putProgress(host, code, "epubcfi(/6/6!/4/2/12/1:0)");
    const after = (await body(await listHighlights(host, code))).highlights;
    expect(after.map((h: { author: { nickname: string } }) => h.author.nickname).sort()).toEqual(["덕돌", "점순"]);

    // 멤버는 처음부터 둘 다 본다
    const member = await login(ENV.SEED_MEMBER_EMAIL, ENV.SEED_MEMBER_PASSWORD);
    expect((await body(await listHighlights(member, code))).highlights).toHaveLength(2);
  });

  it("메모의 CFI와 고른 글자가 실제 EPUB 본문과 맞는다", async () => {
    await seed(getDb());
    const rows = await getDb().select().from(highlights);
    expect(rows.map((r) => [r.cfiRange, r.selectedText])).toEqual([
      ["epubcfi(/6/2!/4/2/6,/1:0,/1:14)", "내가 이렇게 뒤통수를 긁고"],
      ["epubcfi(/6/6!/4/2/4,/1:0,/1:12)", expect.any(String)],
    ]);
  });

  it("여러 번 실행해도 계정과 모임이 늘지 않는다", async () => {
    const first = await seed(getDb());
    const second = await seed(getDb());
    expect(second).toEqual({ code: first.code, created: false });
    expect((await getDb().select({ n: count() }).from(users))[0].n).toBe(2);
    expect((await getDb().select({ n: count() }).from(groups))[0].n).toBe(1);
    expect((await getDb().select({ n: count() }).from(highlights))[0].n).toBe(2);
  });

  it("--reset은 예시 모임을 처음 상태로 다시 만든다(읽기 위치가 앞으로 간 뒤에도)", async () => {
    const first = await seed(getDb());
    const host = await login(ENV.SEED_HOST_EMAIL, ENV.SEED_HOST_PASSWORD);
    await putProgress(host, first.code, "epubcfi(/6/10!/4/2/4/1:0)");
    expect((await body(await listHighlights(host, first.code))).highlights).toHaveLength(2);

    const again = await seed(getDb(), { reset: true });
    expect(again.created).toBe(true);
    expect(again.code).not.toBe(first.code);
    expect((await getDb().select({ n: count() }).from(groups))[0].n).toBe(1);
    expect((await getDb().select({ n: count() }).from(users))[0].n).toBe(2);
    const hostSees = (await body(await listHighlights(host, again.code))).highlights;
    expect(hostSees.map((h: { author: { nickname: string } }) => h.author.nickname)).toEqual(["점순"]);
  });

  it(".env 값이 없으면 이유를 알려 주고 아무것도 만들지 않는다", async () => {
    delete process.env.SEED_MEMBER_PASSWORD;
    await expect(seed(getDb())).rejects.toThrow(".env에 SEED_MEMBER_PASSWORD가 없어요");
    expect((await getDb().select({ n: count() }).from(groups))[0].n).toBe(0);
  });
});
