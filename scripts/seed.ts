// 예시 데이터: 테스트 계정 두 개(방장, 멤버)와 「봄·봄」 모임 하나.
//   로컬:   npm run seed                              (.env의 DATABASE_URL, UPLOAD_DIR 사용)
//   Docker: docker compose run --rm app npm run seed  (compose의 DB와 업로드 볼륨 사용)
// 계정은 .env의 SEED_HOST_EMAIL / SEED_HOST_PASSWORD / SEED_MEMBER_EMAIL / SEED_MEMBER_PASSWORD로 만든다.
// 값이 없으면 이메일은 host@haenggan.test / member@haenggan.test, 비밀번호는 무작위로 만들어 실행 결과에 출력한다.
// 여러 번 실행해도 계정과 모임이 중복으로 생기지 않는다(이미 있으면 그대로 두고, .env에 비밀번호가 있을 때만 그 값으로 맞춘다).
// `npm run seed -- --reset`은 예시 모임을 지우고 처음 상태(읽기 위치·메모)로 다시 만든다. 계정은 그대로 둔다.
//
// 만든 뒤 상태: 읽는 중(READING). 방장은 구간 1까지, 멤버는 구간 3까지 읽었다.
// 방장 메모는 구간 1, 멤버 메모는 구간 3에 있다. 방장으로 로그인하면 멤버의 구간 3 메모가 보이지 않고,
// 구간 3까지 읽으면 나타난다(스포일러 방지).
import { closeDb, getDb } from "../server/db/client";
import { runMigrations } from "../server/db/migrate";
import { seed } from "../server/seed";

(async () => {
  try {
    await runMigrations();
    await seed(getDb(), { reset: process.argv.includes("--reset") });
  } catch (err) {
    console.error(`[행간 시드] 실패: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
})();
