// 페이지 접근 1차 관문(Edge 런타임). 쿠키 서명만 확인하고, 없거나 위조면 로그인 화면으로 보낸다.
// 원래 가려던 주소는 ?next=로 들고 가서, 로그인·회원가입 뒤 그대로 돌아온다(예: /join/ABC234).
// 세션 만료·로그아웃 여부는 DB가 필요하므로 각 페이지와 API가 다시 확인한다.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionCookie } from "@/lib/sessionToken";

const PUBLIC_PAGES = new Set(["/login", "/signup"]);

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PAGES.has(pathname)) return NextResponse.next();

  const secret = process.env.SESSION_SECRET;
  const token = secret ? await verifySessionCookie(request.cookies.get(SESSION_COOKIE)?.value, secret) : null;
  if (token) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // API는 각자 401을 돌려주므로 제외한다. 정적 파일(점이 들어간 경로)도 제외한다.
  matcher: ["/((?!api/|_next/static|_next/image|.*\\..*).*)"],
};
