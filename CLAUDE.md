# 행간 저장소 작업 규칙

## 커밋
- 커밋 메시지와 PR 설명에 `Co-Authored-By`, `Claude-Session`, "Generated with Claude Code" 같은 줄을 넣지 않는다.
  Claude Code 사용자 설정(`~/.claude/settings.json`)의 `attribution`을 `{"commit": "", "pr": "", "sessionUrl": false}`로 꺼 둔다.
- 커밋 전 `npm run typecheck && npm run lint && npm test`가 종료 코드 0이어야 한다(출력이 아니라 종료 코드로 판단).

## 올리지 않는 파일
- 보고서(`docs/report.md`, `docs/report.pdf`)와 보고서 그림(`docs/images/`)은 제출 직전까지 커밋하지 않는다. `.git/info/exclude`에 있다.
- 시연 영상(`docs/demo/`)은 `.gitignore`에 있다.
- 비밀번호·세션 키·테스트 계정 값은 저장소에 쓰지 않는다(키와 설명은 `.env.example`).
