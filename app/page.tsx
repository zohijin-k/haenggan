import { redirect } from "next/navigation";

// 첫 화면은 내 서재다. 로그인 전이면 미들웨어가 로그인 화면으로 보낸다.
export default function HomePage() {
  redirect("/library");
}
