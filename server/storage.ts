// 책·표지 파일 저장소. 서버 볼륨(UPLOAD_DIR)에 두고, 멤버 전용 API로만 내려준다(공개 URL 없음).
// 서비스 함수는 이 인터페이스를 주입받는다. 테스트는 실패하는 저장소를 넣어 롤백을 검증한다.
import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { uploadDir } from "./env";

export interface BookStorage {
  write(relPath: string, data: Uint8Array): Promise<void>;
  remove(relPath: string): Promise<void>;
  open(relPath: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null>;
}

// 저장 경로는 서버가 만든 "books/<uuid>.epub" 같은 값만 쓴다. 혹시라도 루트 밖을 가리키면 거절한다.
function resolveInside(root: string, relPath: string): string {
  const full = path.resolve(root, relPath);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error(`저장소 밖 경로: ${relPath}`);
  return full;
}

export function fileStorage(root: string = uploadDir()): BookStorage {
  return {
    async write(relPath, data) {
      const full = resolveInside(root, relPath);
      await mkdir(path.dirname(full), { recursive: true });
      // 임시 파일에 다 쓴 뒤 이름을 바꿔, 반쯤 쓴 파일이 남지 않게 한다.
      const tmp = `${full}.${randomUUID()}.tmp`;
      try {
        await writeFile(tmp, data);
        await rename(tmp, full);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    },
    async remove(relPath) {
      await rm(resolveInside(root, relPath), { force: true });
    },
    async open(relPath) {
      const full = resolveInside(root, relPath);
      try {
        const { size } = await stat(full);
        return { stream: Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>, size };
      } catch {
        return null;
      }
    },
  };
}

let current: BookStorage | null = null;

export function getStorage(): BookStorage {
  current ??= fileStorage();
  return current;
}
