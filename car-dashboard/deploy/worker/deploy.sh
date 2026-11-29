#!/usr/bin/env bash
# Deploys / updates the Facebook bot on a server over SSH, from car-dashboard/:
#
#   deploy/worker/deploy.sh root@<server-ip>
#
# First run: installs Docker and a firewall (22, 80, 443 only), then stops and
# asks you to put the secrets into /opt/fbbot/worker.env on the server
# (template: deploy/worker/worker.env.example). Every run after that uploads
# the committed code (git HEAD, no local secrets) and rebuilds the container.
set -euo pipefail

TARGET="${1:?usage: deploy/worker/deploy.sh root@<server-ip>}"
REMOTE_DIR=/opt/fbbot

cd "$(git rev-parse --show-toplevel)"

echo "→ preparing $TARGET"
ssh "$TARGET" 'bash -s' <<'EOF'
set -euo pipefail
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
if command -v ufw >/dev/null; then
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
fi
mkdir -p /opt/fbbot
EOF

echo "→ uploading $(git rev-parse --short HEAD)"
git archive --format=tar HEAD car-dashboard | ssh "$TARGET" "rm -rf $REMOTE_DIR/app && mkdir -p $REMOTE_DIR/app && tar -x -C $REMOTE_DIR/app --strip-components=1"

if ! ssh "$TARGET" "test -s $REMOTE_DIR/worker.env"; then
  scp car-dashboard/deploy/worker/worker.env.example "$TARGET:$REMOTE_DIR/worker.env"
  echo
  echo "First deploy: fill in $REMOTE_DIR/worker.env on the server, then run this script again:"
  echo "  ssh $TARGET nano $REMOTE_DIR/worker.env"
  exit 1
fi

echo "→ building and starting"
ssh "$TARGET" "ln -sf $REMOTE_DIR/worker.env $REMOTE_DIR/app/deploy/worker/worker.env && cd $REMOTE_DIR/app && docker compose -f deploy/worker/docker-compose.yml up -d --build && docker image prune -f >/dev/null && docker compose -f deploy/worker/docker-compose.yml ps"
echo "Done. Health: https://\$WORKER_DOMAIN/health"
