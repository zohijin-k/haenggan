import bcrypt from "bcryptjs";
import { bcryptCost } from "../env";

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, bcryptCost());
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// 없는 이메일로 로그인할 때도 비슷한 시간을 쓰게 해서, 응답 시간으로 가입 여부를 알아내기 어렵게 한다.
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= bcrypt.hash("haenggan-dummy-password", bcryptCost());
  await bcrypt.compare(plain, await dummyHash);
}
