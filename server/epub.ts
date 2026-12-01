// 업로드한 EPUB 검사와 메타데이터 추출. DOM 없이 서버에서 돈다.
// 검사 항목(docs/design.md 5절): zip 서명, 첫 항목 mimetype = application/epub+zip,
// META-INF/container.xml → OPF 경로 → OPF 존재, spine 항목 1개 이상. 크기 상한은 호출하는 쪽에서 먼저 본다.
import JSZip from "jszip";
import { ApiError } from "./http";

export const MAX_EPUB_BYTES = 30 * 1024 * 1024;
const MAX_XML_BYTES = 2 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;

export type EpubInfo = {
  title: string | null;
  author: string | null;
  spineCount: number;
  cover: { data: Uint8Array; ext: "jpg" | "png" | "gif" | "webp"; mediaType: string } | null;
};

const invalid = (why: string) => new ApiError(400, "EPUB_INVALID", `올바른 EPUB 파일이 아니에요(${why}).`);

// zip 안 항목의 압축 해제 크기. jszip은 공개 API로 주지 않아 내부 값을 읽는다(zip 폭탄 방지용 상한 검사).
function uncompressedSize(file: JSZip.JSZipObject): number | undefined {
  const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  return typeof size === "number" ? size : undefined;
}

async function readText(zip: JSZip, path: string, what: string): Promise<string> {
  const file = zip.file(path);
  if (!file) throw invalid(`${what} 없음`);
  const size = uncompressedSize(file);
  if (size !== undefined && size > MAX_XML_BYTES) throw invalid(`${what}이 너무 큼`);
  const text = await file.async("string");
  if (text.length > MAX_XML_BYTES) throw invalid(`${what}이 너무 큼`);
  return text;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? null) : null;
}

function firstElementText(xml: string, localName: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${localName}>`, "i").exec(xml);
  if (!m) return null;
  const text = decodeXml(m[1]);
  return text ? text.slice(0, 200) : null;
}

function resolvePath(baseFile: string, href: string): string {
  const parts = baseFile.split("/").slice(0, -1);
  for (const seg of decodeURIComponent(href.split("#")[0]).split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

const COVER_TYPES: Record<string, EpubInfo["cover"] extends infer C ? (C extends { ext: infer E } ? E : never) : never> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

export async function inspectEpub(bytes: Uint8Array): Promise<EpubInfo> {
  if (bytes.length === 0) throw invalid("빈 파일");
  if (bytes.length > MAX_EPUB_BYTES) {
    throw new ApiError(413, "EPUB_TOO_LARGE", `EPUB은 ${MAX_EPUB_BYTES / 1024 / 1024}MB까지 올릴 수 있어요.`);
  }
  // zip 로컬 파일 헤더 서명 "PK\x03\x04"
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw invalid("zip 아님");
  // EPUB(OCF)은 첫 항목 이름이 mimetype이어야 한다. 로컬 헤더의 파일 이름은 30바이트 뒤에 있다.
  const nameLength = bytes[26] | (bytes[27] << 8);
  const firstName = new TextDecoder().decode(bytes.subarray(30, 30 + nameLength));
  if (firstName !== "mimetype") throw invalid("첫 항목이 mimetype이 아님");

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw invalid("zip을 열 수 없음");
  }

  const mimetype = (await readText(zip, "mimetype", "mimetype")).trim();
  if (mimetype !== "application/epub+zip") throw invalid("mimetype이 다름");

  const container = await readText(zip, "META-INF/container.xml", "container.xml");
  const rootfileTag = /<(?:[\w-]+:)?rootfile\b[^>]*>/i.exec(container)?.[0];
  const opfPath = rootfileTag ? attr(rootfileTag, "full-path") : null;
  if (!opfPath) throw invalid("container.xml에 OPF 경로 없음");
  const opf = await readText(zip, opfPath, "OPF");

  const spine = /<(?:[\w-]+:)?spine\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?spine>/i.exec(opf)?.[1] ?? "";
  const spineCount = (spine.match(/<(?:[\w-]+:)?itemref\b/gi) ?? []).length;
  if (spineCount === 0) throw invalid("본문(spine)이 비어 있음");

  const items = Array.from(opf.matchAll(/<(?:[\w-]+:)?item\b[^>]*>/gi), (m) => m[0]);
  const coverId = Array.from(opf.matchAll(/<(?:[\w-]+:)?meta\b[^>]*>/gi), (m) => m[0])
    .filter((t) => attr(t, "name") === "cover")
    .map((t) => attr(t, "content"))[0];
  const coverItem =
    items.find((t) => (attr(t, "properties") ?? "").split(/\s+/).includes("cover-image")) ??
    (coverId ? items.find((t) => attr(t, "id") === coverId) : undefined);

  let cover: EpubInfo["cover"] = null;
  if (coverItem) {
    const mediaType = attr(coverItem, "media-type") ?? "";
    const href = attr(coverItem, "href");
    const ext = COVER_TYPES[mediaType];
    const file = href && ext ? zip.file(resolvePath(opfPath, href)) : null;
    const size = file ? uncompressedSize(file) : undefined;
    if (file && ext && (size === undefined || size <= MAX_COVER_BYTES)) {
      const data = await file.async("uint8array");
      if (data.length <= MAX_COVER_BYTES) cover = { data, ext, mediaType };
    }
  }

  return {
    title: firstElementText(opf, "title"),
    author: firstElementText(opf, "creator"),
    spineCount,
    cover,
  };
}
