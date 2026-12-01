# 행간 배포 (JCloud)

대상 서버: Ubuntu 24.04, CPU 2, 메모리 2GB, 디스크 10GB(여유 약 4GB), SSH `s.jedutools.io:<포트>`, 사용자 `ubuntu`, 키 파일 접속.
아키텍처는 amd64로 가정하고 첫 접속 때 `uname -m`으로 확인한다(`deploy.sh`가 매번 확인해 맞춘다).

## 1. 구조

```
Mac                                         JCloud 서버 (~/haenggan)
───                                         ─────────────────────────
docker buildx build --platform linux/amd64  compose.prod.yaml
docker save | gzip ── scp ──────────────▶   docker load
                                            ├─ secrets (한 번 실행: DB 비밀번호·세션 키를 볼륨에 만듦)
                                            ├─ db   postgres:17-alpine, 메모리 384m, 포트 안 엶
                                            └─ app  haenggan-app:<커밋>, 메모리 768m, APP_PORT(기본 80) → 3000
                                               시작할 때 마이그레이션 적용, /api/health로 상태 확인
```

- **서버에서는 빌드하지 않는다.** 빌드는 컨테이너 메모리 600–740MB(512MB에서는 실패)와 수 GB의 빌드 캐시가 필요해
  메모리 2GB·디스크 여유 4GB 서버에는 맞지 않는다. 실측은 9절.
- 비밀값은 저장소에도, 전송 경로에도 없다. 서버에서 처음 뜰 때 `secrets` 서비스가 만든다.
- HTTP로 서비스하므로 `COOKIE_SECURE=false`(HTTPS가 아니면 `Secure` 쿠키가 저장되지 않아 로그인이 안 된다).

## 2. 처음 한 번: 서버 준비

```sh
chmod 600 <키 파일>
ssh -i <키 파일> -p <포트> ubuntu@s.jedutools.io 'uname -m; df -h /; free -h'
scp -i <키 파일> -P <포트> scripts/server-setup.sh ubuntu@s.jedutools.io:~/
ssh -i <키 파일> -p <포트> ubuntu@s.jedutools.io 'bash ~/server-setup.sh'
```

`server-setup.sh`가 하는 일(여러 번 실행해도 안전): Docker 설치(공식 apt 저장소, compose 플러그인 포함),
스왑 1GB(`/swapfile`), `ubuntu` 사용자를 `docker` 그룹에 추가, `~/haenggan` 폴더 만들기.
docker 그룹은 **다시 접속해야** 적용된다.

## 3. 처음 한 번: 서버의 `.env`

서버의 `~/haenggan/.env`에 필요한 값만 둔다. 이 파일은 서버에만 있다.

```sh
ssh -i <키 파일> -p <포트> ubuntu@s.jedutools.io
cat > ~/haenggan/.env <<'EOF'
APP_PORT=80
SEED_HOST_EMAIL=<방장 테스트 계정 이메일>
SEED_HOST_PASSWORD=<8자 이상>
SEED_MEMBER_EMAIL=<멤버 테스트 계정 이메일>
SEED_MEMBER_PASSWORD=<8자 이상>
EOF
chmod 600 ~/haenggan/.env
```

| 키 | 뜻 |
|---|---|
| `APP_PORT` | 외부에서 웹에 접속할 포트. 외부 접속 방법이 정해지면 그 포트로 바꾼다(기본 80) |
| `APP_IMAGE_TAG` | 지금 띄운 이미지 태그(커밋). `deploy.sh`가 쓴다 |
| `TRUST_PROXY` | 앞에 리버스 프록시가 있을 때만 `true` |
| `SEED_*` | 예시 데이터의 테스트 계정 |

## 4. 배포 (Mac에서)

```sh
export JCLOUD_HOST=s.jedutools.io JCLOUD_PORT=<포트> JCLOUD_KEY=<키 파일 경로>
bash scripts/deploy.sh          # 처음 배포라면: bash scripts/deploy.sh --seed
```

| 단계 | 하는 일 |
|---|---|
| 1 | 서버 `uname -m`으로 플랫폼 결정, 서버 디스크·메모리·Docker 확인 |
| 2 | `docker buildx build --platform linux/amd64 -t haenggan-app:<커밋> --load .` |
| 3 | `docker save \| gzip -1` (약 80MB) |
| 4 | `scp`로 이미지와 `compose.prod.yaml` 전송 |
| 5 | 서버: `docker load` → `.env`의 `APP_IMAGE_TAG` 갱신 → `docker compose -f compose.prod.yaml up -d --wait`(마이그레이션은 app 시작 때 적용) → 로그에서 "마이그레이션 적용 완료" 확인 → 컨테이너 안에서 `/api/health` → `deployments.log`에 기록 → 지금 것과 바로 전 이미지만 남기고 정리 |
| 6 | 외부에서 `http://<호스트>:<APP_PORT>/api/health` 시도(실패해도 배포는 끝남. 7절 확인). JCloud처럼 밖의 포트가 서버 안 포트와 다르면(24025 → 80) 이 시도는 실패로 나오므로 밖의 포트로 직접 확인한다(10절) |

- 커밋하지 않은 변경이 있으면 경고한다. 배포한 커밋은 서버 `~/haenggan/deployments.log`에 남는다(LMS에 적을 SHA).
- `DRY_RUN=1 bash scripts/deploy.sh`는 실행할 명령만 보여 준다.
- 2026-12-01 서버 없이 확인한 것: 문법 검사, DRY_RUN, 그리고 5단계 서버 스크립트를 Linux 컨테이너(docker:27-cli)에서
  실제로 세 번 연속 실행(불러오기·띄우기·마이그레이션·헬스체크·이전 이미지 하나만 남기기·메모리 제한 768MiB/384MiB·DB 포트 닫힘·시드).
  같은 날 실제 JCloud 서버에 배포했다(10절).

## 5. 확인

1. 다른 컴퓨터 브라우저에서 `http://s.jedutools.io:<APP_PORT>/` → 로그인 화면
2. 시드 방장 계정으로 로그인 → 예시 모임 → 구간 1에는 내 메모, 멤버의 구간 3 메모는 안 보임 → 목차에서 구간 3 → 나타남
3. 개발자 도구 Network에서 API가 `localhost`가 아닌 배포 주소로 가는지(모든 API는 같은 출처의 `/api/...`)

## 6. 운영

```sh
cd ~/haenggan
docker compose -f compose.prod.yaml ps
docker compose -f compose.prod.yaml logs -f app
docker compose -f compose.prod.yaml run --rm app npm run seed -- --reset   # 예시 모임을 처음 상태로
docker compose -f compose.prod.yaml exec db pg_dump -U haenggan haenggan > backup.sql
```

**되돌리기:** `deployments.log`에서 바로 전 태그를 보고 `.env`의 `APP_IMAGE_TAG`를 그 값으로 바꾼 뒤
`docker compose -f compose.prod.yaml up -d --wait`. 바로 전 이미지 하나는 서버에 남아 있다.

`docker compose down`은 볼륨을 지우지 않는다. `down -v`는 DB·업로드·비밀값을 모두 지우므로 쓰지 않는다.

## 7. 문제가 생겼을 때

| 증상 | 확인할 것 |
|---|---|
| `ssh`가 거절됨 | 키 파일 권한 `chmod 600`, 포트(`-p`, scp는 `-P`), 사용자 `ubuntu` |
| 서버에서 `permission denied ... docker.sock` | `server-setup.sh` 뒤 다시 접속했는지(`id -nG`에 docker) |
| Mac에서 빌드 실패 | `df -h /`(여유 10GB 이상), Docker Desktop 실행 여부, `docker buildx ls`에 linux/amd64 |
| `docker load`가 `no space left on device` | 서버 `df -h /`, `docker system df`, 8절 정리 명령. 이미지 압축 파일은 불러온 뒤 바로 지운다 |
| `up --wait`가 실패 | `docker compose -f compose.prod.yaml logs db app`. 마이그레이션 실패면 app이 바로 끝난다(로그에 "마이그레이션 실패"). 메모리 부족이면 `docker inspect haenggan-app-1 --format '{{.State.OOMKilled}}'` |
| 서버 안에서는 되는데 밖에서 안 열림 | `APP_PORT`가 JCloud에서 밖으로 열린 포트인지, `sudo ufw status`, `ss -ltnp \| grep <포트>`. 80이 막혀 있으면 열린 포트로 `APP_PORT`를 바꾸고 `up -d` |
| 로그인하면 바로 다시 로그인 화면 | HTTP인데 `COOKIE_SECURE=true`가 아닌지(compose.prod.yaml은 false) |
| 로그인이 "잠시 후 다시 시도해 주세요." | 같은 이메일로 15분에 10번을 넘겼다. 15분 기다리거나 app 재시작(횟수는 메모리에만 있음) |
| 메모가 안 보임 | 정상일 수 있다: 그 사람의 진행 위치보다 뒤의 메모는 서버가 내려주지 않는다 |

## 8. 디스크 관리

서버 여유는 약 4GB다. 대략: app 이미지 약 300MB(압축 해제), postgres:17-alpine 약 280MB, 전송 파일 약 80MB(불러온 뒤 삭제).

```sh
# 큰 작업 전에 (Mac·서버 모두)
df -h /
docker system df

# 정리 (실행 중인 컨테이너와 볼륨은 지우지 않는다)
docker image prune -f            # 태그 없는 이미지
docker builder prune -f          # 빌드 캐시(Mac). 2026-12-01 이 Mac에서 빌드 몇 번 만에 5.3GB가 쌓였다
docker images haenggan-app       # 서버: deploy.sh가 지금 것과 바로 전 것만 남긴다
```

- `docker system prune -a --volumes`는 **볼륨(DB 데이터, 업로드 파일, 비밀값)까지 지우므로 쓰지 않는다.**
- 디스크가 가득 차면 Docker 내부 DB가 깨질 수 있다(2026-12-01 Mac에서 실제로 겪었고 Docker Desktop 초기화가 필요했다).
- Mac의 Docker Desktop은 비운 공간을 macOS에 바로 돌려주지 않는다. Docker 안의 여유는 `docker system df`로 본다.

## 9. 측정값

**Next.js 빌드 메모리 (2026-12-01, Mac Docker Desktop, linux/arm64 컨테이너, 8 CPU, 스왑 없음):**

| 컨테이너 메모리 상한 | 결과 | cgroup `memory.peak` | 시간 |
|---|---|---|---|
| 4GB | 성공 | 740MB | 80초 |
| 1GB | 성공 | 623MB | 33초 |
| 768MB | 성공 | 608MB | 31초 |
| 512MB | **실패**(build worker SIGABRT) | - | - |

프로세스별 RSS 합계(약 1.3GB)는 워커가 공유하는 페이지를 중복으로 센 값이라 실제 사용량은 cgroup 값이다.
실행 중 메모리는 app 약 40MB, db 약 30MB(예시 데이터 수준).

**amd64 이미지 (Apple Silicon에서 buildx, QEMU 에뮬레이션):** 빌드 121초, `docker save | gzip -1` 77MB, 에뮬레이션 실행 시 `process.arch`는 `x64`.

## 10. 배포 기록

| 항목 | 값 |
|---|---|
| 날짜 | 2026-12-01 (KST) |
| 배포 커밋 SHA | **main의 최신 커밋**(이 표를 고친 커밋). 이미지 태그는 그 SHA 앞 12자(`haenggan-app:<SHA>`)이고, 서버 `~/haenggan/deployments.log`의 마지막 줄과 `.env`의 `APP_IMAGE_TAG`로 확인한다. 제출 SHA는 LMS에 기재 |
| 배포 이력 | ① 2026-12-01 첫 배포 `5d4e6aaf8218`(docs: README, report…) ② 같은 날 `5f258c1cf22b`(fix(join)…) ③ 저장소 이전 뒤 main 최신 커밋으로 다시 배포(시드는 다시 돌리지 않음). ①②의 서버 로그에는 저장소를 옮기기 전 SHA(`5a7e1eae3f97`, `bb7b58cdc46e`)로 남아 있다. 옮길 때 커밋 메시지와 보고서 파일만 정리해서 코드는 같다 |
| 접속 주소 | http://s.jedutools.io:24025 (서버 안 80 → 밖 24025). 테스트 계정은 LMS에 기재 |
| 서버 | Ubuntu 24.04.5 LTS, 사용자 `ubuntu`, SSH는 밖 14025 → 서버 안 7777 |
| `uname -m` / 메모리 / 디스크 여유 | 첫 접속: `x86_64` / 1961MB(스왑 없음) / `/` 8.7G 중 6.6G 여유. 배포 뒤: 사용 511MB, 스왑 1GB(사용 0) / 4.4G 여유(50%) |
| 서버 준비 | `server-setup.sh`: Docker 29.10.1(compose 플러그인), 스왑 1GB, `ubuntu`를 docker 그룹에 추가 |
| 서버 `.env` | `APP_PORT=80`, `COOKIE_SECURE=false`, `SEED_*`(로컬과 다른 비밀번호). `COOKIE_SECURE`는 `compose.prod.yaml`이 이미 `"false"`로 고정해 기록용이다 |
| 배포 | `bash scripts/deploy.sh --seed`: `up --wait`로 secrets→db→app 순서로 healthy, "마이그레이션 적용 완료", 컨테이너 안 `/api/health` → `{"ok":true}`, 시드로 계정 두 개와 「봄·봄」 모임(READING) 생성 |
| 서버 밖(Mac)에서 확인 | `GET /` 307(→ 로그인), `GET /login` 200, `GET /api/health` 200 `{"ok":true}`. 방장 로그인 200(`hg_session` 쿠키 HttpOnly, Secure 아님) → 예시 모임 → `/highlights`는 1개, 방장 자신의 구간 1 메모뿐이고 멤버의 구간 3 메모는 오지 않음. 대조로 멤버 로그인 시 구간 1(방장)·구간 3(자기) 2개 |
| `docker stats --no-stream` | app 44.9MiB / 768MiB(5.9%), db 26.9MiB / 384MiB(7.0%), CPU 0–0.1% |
| 서버 이미지 | `haenggan-app` 308MB(압축 82MB), `postgres:17-alpine` 424MB. 빌드 캐시 0(서버에서 빌드하지 않음) |
| 재부팅 | `sudo systemctl reboot` 뒤 약 34초 만에 밖에서 `/api/health` 200. 부팅 시각 19:23:51, app·db 모두 `restart: unless-stopped`로 스스로 다시 뜨고 healthy, 스왑 유지, 방장 로그인과 메모(구간 1의 1개) 그대로 |
| 문제와 해결 | `deploy.sh` 마지막 외부 확인이 `http://s.jedutools.io:80`(서버 안 `APP_PORT`)을 시도해 연결 실패로 나왔다. JCloud는 밖 24025를 안 80으로 넘기므로 정상이며, 밖의 포트 24025로 직접 확인했다 |
