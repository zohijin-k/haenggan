"""
시연용 EPUB 「봄·봄」(김유정) 생성기. 파이썬 표준 라이브러리만 쓴다.

원문: 한국어 위키문헌 「봄봄」 리비전 458652 (2026-08-26T05:48:43Z)
  https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid=458652
  - 저작권: 퍼블릭 도메인(작가 1937년 사망, 위키문헌 {{PD-old-70}}).
  - 위키문헌 페이지는 CC BY-SA 4.0. 위키문헌 판은 저본(옮긴 판본)을 밝히지 않았고 대부분 현대 표기다.
  - 최초 발표: 『조광』 1935년 12월호.
원작에는 장 구분이 없다. 스포일러 방지 시연을 위해 문단 경계에서 글자 수가 비슷한 5개 구간으로 나눈다.

사용법:
  # 원문을 다시 받을 때(이미 seed/source/bombom.wikitext에 있음)
  curl -A "haenggan-sample-builder/1.0" -o seed/source/bombom.wikitext \
    "https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&action=raw&oldid=458652"
  python3 scripts/make_sample_epub.py            # seed/bombom.epub 생성
  python3 scripts/make_sample_epub.py SRC OUT    # 경로 지정

같은 입력이면 매번 같은 바이트의 EPUB이 나온다(ZIP 시각·식별자 고정).
"""
import html
import re
import sys
import uuid
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT / "seed" / "source" / "bombom.wikitext"
DEFAULT_OUT = ROOT / "seed" / "bombom.epub"

REVISION = 458652
REVISION_TIME = "2026-08-26T05:48:43Z"
SOURCE_URL = f"https://ko.wikisource.org/w/index.php?title=%EB%B4%84%EB%B4%84&oldid={REVISION}"
SECTIONS = 5
TITLE = "봄·봄"
AUTHOR = "김유정"
BOOK_ID = f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, SOURCE_URL)}"
ZIP_TIME = (1980, 1, 1, 0, 0, 0)


def extract_paragraphs(wikitext: str) -> list[str]:
    """머리말·위키백과 틀 뒤부터 본문 끝(</div>)까지를 문단 목록으로 돌려준다."""
    marker = "{{위키백과|봄봄}}"
    start = wikitext.index(marker) + len(marker)
    end = wikitext.index("</div>", start)
    paragraphs = []
    for block in re.split(r"\n\s*\n", wikitext[start:end]):
        # MediaWiki는 문단 안의 한 줄 바꿈을 공백으로 그린다.
        text = re.sub(r"\s*\n\s*", " ", block).strip()
        if not text:
            continue
        if re.search(r"\[\[|\{\{|<|''", text):
            raise ValueError(f"본문에 처리하지 않은 위키 문법이 있어요: {text[:60]}")
        paragraphs.append(text)
    return paragraphs


def split_sections(paragraphs: list[str], count: int) -> list[list[str]]:
    """누적 글자 수가 전체의 k/count에 가장 가까운 문단 경계에서 자른다."""
    total = sum(len(p) for p in paragraphs)
    # boundary[i] = 문단 i 앞까지의 누적 글자 수 (i = 1..n-1 이 자를 수 있는 경계)
    running, boundary = 0, []
    for p in paragraphs:
        boundary.append(running)
        running += len(p)
    # 문장이 문단을 넘어 이어지는 곳에서는 자르지 않는다.
    #   - 앞 문단이 대사이고 이번 문단이 "하고/하니까 …"처럼 "하"로 시작: 대사에 이어지는 문장
    #   - 앞 문단이 쉼표로 끝남: 다음 문단의 대사로 이어지는 문장
    def continues_previous(i: int) -> bool:
        prev = paragraphs[i - 1].strip()
        after_quote = prev[:1] in "\"“'‘" and paragraphs[i].startswith("하")
        return after_quote or prev.endswith(",")

    cuts = []
    for k in range(1, count):
        target = total * k / count
        lo = (cuts[-1] + 1) if cuts else 1
        hi = len(paragraphs) - (count - k)
        candidates = [i for i in range(lo, hi + 1) if not continues_previous(i)] or list(range(lo, hi + 1))
        cuts.append(min(candidates, key=lambda i: abs(boundary[i] - target)))
    bounds = [0, *cuts, len(paragraphs)]
    return [paragraphs[a:b] for a, b in zip(bounds, bounds[1:])]


def xhtml(title: str, body: str) -> str:
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ko" lang="ko">
<head>
<meta charset="utf-8"/>
<title>{html.escape(title)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
{body}
</body>
</html>
"""


def section_doc(index: int, paragraphs: list[str]) -> str:
    title = f"구간 {index}"
    paras = "\n".join(f"<p>{html.escape(p, quote=False)}</p>" for p in paragraphs)
    return xhtml(f"{TITLE} · {title}", f'<section epub:type="chapter">\n<h2>{title}</h2>\n{paras}\n</section>')


def colophon_doc() -> str:
    url = html.escape(SOURCE_URL)
    body = f"""<section epub:type="colophon">
<h2>출처</h2>
<p>{TITLE} — {AUTHOR}. 최초 발표 『조광』 1935년 12월호.</p>
<p>본문은 한국어 위키문헌 「봄봄」 리비전 {REVISION}({REVISION_TIME})을 옮겼다.
위키문헌 판은 저본을 밝히지 않았으며 대부분 현대 표기로 되어 있다.</p>
<p><a href="{url}">{url}</a></p>
<p>작품은 퍼블릭 도메인이다(작가 1937년 사망). 위키문헌 페이지는 CC BY-SA 4.0
(https://creativecommons.org/licenses/by-sa/4.0/)으로 공개되어 있으며, 이 전자책도 같은 조건으로 배포한다.</p>
<p>원작에는 장 구분이 없다. 행간 시연(읽은 만큼만 메모 공개)을 위해 문단 경계에서
글자 수가 비슷한 {SECTIONS}개 구간으로 나누었고, 구간 제목은 편집자가 붙였다.</p>
<p>위키문헌 판에서 바꾼 것: 구간 나눔과 구간 제목 추가, 문단 안의 줄바꿈을 공백으로 바꿈, 위키 틀·분류 제거.
본문 문장은 고치지 않았다. 본문 저작권 표시: 위키문헌 기여자.</p>
</section>"""
    return xhtml(f"{TITLE} · 출처", body)


def nav_doc(count: int) -> str:
    items = "\n".join(f'<li><a href="sec{i:02d}.xhtml">구간 {i}</a></li>' for i in range(1, count + 1))
    body = f"""<nav epub:type="toc" id="toc">
<h1>{TITLE}</h1>
<ol>
{items}
<li><a href="colophon.xhtml">출처</a></li>
</ol>
</nav>"""
    return xhtml(TITLE, body)


def opf(count: int) -> str:
    sections = [f"sec{i:02d}" for i in range(1, count + 1)]
    manifest = "\n".join(
        [
            '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
            '<item id="css" href="style.css" media-type="text/css"/>',
            *[f'<item id="{s}" href="{s}.xhtml" media-type="application/xhtml+xml"/>' for s in sections],
            '<item id="colophon" href="colophon.xhtml" media-type="application/xhtml+xml"/>',
        ]
    )
    spine = "\n".join([*[f'<itemref idref="{s}"/>' for s in sections], '<itemref idref="colophon"/>'])
    return f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ko">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">{BOOK_ID}</dc:identifier>
<dc:title>{TITLE}</dc:title>
<dc:creator>{AUTHOR}</dc:creator>
<dc:language>ko</dc:language>
<dc:date>1935-12</dc:date>
<dc:source>{html.escape(SOURCE_URL)}</dc:source>
<dc:rights>작품: 퍼블릭 도메인. 위키문헌 본문: CC BY-SA 4.0.</dc:rights>
<meta property="dcterms:modified">{REVISION_TIME}</meta>
</metadata>
<manifest>
{manifest}
</manifest>
<spine>
{spine}
</spine>
</package>
"""


CONTAINER = """<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
"""

STYLE = """body { line-height: 1.8; margin: 0 1em; }
h1, h2 { font-size: 1.2em; margin: 1.5em 0 1em; }
p { margin: 0 0 0.9em; text-indent: 1em; }
"""


def write_epub(out: Path, files: list[tuple[str, str]]) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w") as z:
        # mimetype은 첫 항목이고 압축하지 않아야 한다(EPUB OCF 규칙).
        info = zipfile.ZipInfo("mimetype", ZIP_TIME)
        info.compress_type = zipfile.ZIP_STORED
        z.writestr(info, "application/epub+zip")
        for name, content in files:
            info = zipfile.ZipInfo(name, ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, content.encode("utf-8"))


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_OUT
    paragraphs = extract_paragraphs(src.read_text(encoding="utf-8"))
    sections = split_sections(paragraphs, SECTIONS)

    files = [
        ("META-INF/container.xml", CONTAINER),
        ("OEBPS/content.opf", opf(len(sections))),
        ("OEBPS/nav.xhtml", nav_doc(len(sections))),
        ("OEBPS/style.css", STYLE),
        *[(f"OEBPS/sec{i:02d}.xhtml", section_doc(i, s)) for i, s in enumerate(sections, start=1)],
        ("OEBPS/colophon.xhtml", colophon_doc()),
    ]
    write_epub(out, files)

    print(f"{out.relative_to(ROOT) if out.is_relative_to(ROOT) else out} — 문단 {len(paragraphs)}개, {sum(len(p) for p in paragraphs)}자")
    for i, s in enumerate(sections, start=1):
        print(f"  구간 {i}: 문단 {len(s)}개, {sum(len(p) for p in s)}자, 시작 “{s[0][:20]}…”")


if __name__ == "__main__":
    main()
