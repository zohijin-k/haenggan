#!/usr/bin/env bash
# JCloud 서버 준비. 서버에서 ubuntu 사용자로 한 번만 실행한다(여러 번 실행해도 안전).
#   scp -i <키> -P <포트> scripts/server-setup.sh ubuntu@<호스트>:~/
#   ssh -i <키> -p <포트> ubuntu@<호스트> 'bash ~/server-setup.sh'
# 하는 일: Docker 설치(공식 apt 저장소), 스왑 1GB, ubuntu 사용자를 docker 그룹에 추가.
set -euo pipefail

echo "== 서버 정보"
echo "아키텍처: $(uname -m)   (x86_64 = amd64, aarch64 = arm64)"
. /etc/os-release && echo "OS: ${PRETTY_NAME}"
df -h / | tail -1
free -h | sed -n '1,2p'

echo "== Docker"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "이미 설치됨: $(docker --version)"
else
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  codename="${UBUNTU_CODENAME:-$VERSION_CODENAME}"
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${codename} stable" |
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  sudo systemctl enable --now docker
  echo "설치됨: $(docker --version)"
fi

if id -nG ubuntu | grep -qw docker; then
  echo "ubuntu 사용자는 이미 docker 그룹"
else
  sudo usermod -aG docker ubuntu
  echo "ubuntu 사용자를 docker 그룹에 추가했어요. 한 번 로그아웃했다가 다시 접속해야 적용돼요."
fi

echo "== 스왑 1GB"
if swapon --show=NAME --noheadings | grep -qx /swapfile; then
  echo "이미 켜져 있음"
else
  if [ ! -f /swapfile ]; then
    sudo fallocate -l 1G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
  fi
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  echo "켰어요"
fi
swapon --show

mkdir -p "$HOME/haenggan"
echo "== 끝. 앱 파일은 ~/haenggan 에 둔다(scripts/deploy.sh가 채운다)."
