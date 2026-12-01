import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { ApiError } from "./http";
import { MAX_EPUB_BYTES, inspectEpub } from "./epub";

const BOMBOM = new Uint8Array(readFileSync(path.join(__dirname, "..", "seed", "bombom.epub")));

const CONTAINER = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;
const OPF = (extra = "", spine = '<itemref idref="c1"/>') => `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>A &amp; B</dc:title><dc:creator>작가</dc:creator>${extra}</metadata>
<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
<item id="img" href="images/cover.png" media-type="image/png" properties="cover-image"/></manifest>
<spine>${spine}</spine></package>`;

async function makeZip(entries: [string, string | Uint8Array][], opts: { storeFirst?: boolean } = {}) {
  const zip = new JSZip();
  for (const [name, content] of entries) {
    zip.file(name, content, { compression: opts.storeFirst && name === "mimetype" ? "STORE" : "DEFLATE" });
  }
  return zip.generateAsync({ type: "uint8array" });
}

async function rejection(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return { status: (e as ApiError).status, code: (e as ApiError).code, message: (e as ApiError).message };
  }
  throw new Error("거절해야 하는데 통과했어요");
}

describe("inspectEpub", () => {
  it("시연용 「봄·봄」에서 제목·저자·spine 수를 읽는다", async () => {
    const info = await inspectEpub(BOMBOM);
    expect(info).toMatchObject({ title: "봄·봄", author: "김유정", spineCount: 6, cover: null });
  });

  it("표지(cover-image)와 XML 엔티티를 처리한다", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const bytes = await makeZip(
      [
        ["mimetype", "application/epub+zip"],
        ["META-INF/container.xml", CONTAINER],
        ["OPS/book.opf", OPF()],
        ["OPS/images/cover.png", png],
      ],
      { storeFirst: true }
    );
    const info = await inspectEpub(bytes);
    expect(info.title).toBe("A & B");
    expect(info.author).toBe("작가");
    expect(info.cover).toEqual({ data: png, ext: "png", mediaType: "image/png" });
  });

  it.each([
    ["zip이 아닌 파일", async () => new TextEncoder().encode("hello, not a zip")],
    ["첫 항목이 mimetype이 아님", () => makeZip([["META-INF/container.xml", CONTAINER], ["mimetype", "application/epub+zip"]])],
    ["mimetype 내용이 다름", () => makeZip([["mimetype", "application/zip"], ["META-INF/container.xml", CONTAINER]])],
    ["container.xml 없음", () => makeZip([["mimetype", "application/epub+zip"], ["OPS/book.opf", OPF()]])],
    ["container.xml이 가리키는 OPF 없음", () => makeZip([["mimetype", "application/epub+zip"], ["META-INF/container.xml", CONTAINER]])],
    [
      "spine이 비어 있음",
      () =>
        makeZip([
          ["mimetype", "application/epub+zip"],
          ["META-INF/container.xml", CONTAINER],
          ["OPS/book.opf", OPF("", "")],
        ]),
    ],
  ])("400으로 거절한다: %s", async (_, make) => {
    const err = await rejection(inspectEpub(await make()));
    expect(err).toMatchObject({ status: 400, code: "EPUB_INVALID" });
    expect(err.message).toMatch(/^올바른 EPUB 파일이 아니에요\(.+\)\.$/);
  });

  it("빈 파일은 400, 크기 상한을 넘으면 413", async () => {
    expect(await rejection(inspectEpub(new Uint8Array()))).toMatchObject({ status: 400 });
    const big = new Uint8Array(MAX_EPUB_BYTES + 1);
    big.set(BOMBOM);
    expect(await rejection(inspectEpub(big))).toMatchObject({ status: 413, code: "EPUB_TOO_LARGE" });
  });
});
