#!/usr/bin/env bash
# The front container passes the client address to the backend and the proxy in
# X-Forwarded-For, and drops Forwarded. A client cannot choose its address; an
# address in TRUSTED_PROXIES may pass on the one it received.
#
# Runs the front service's command from compose.yaml on the nginx image of
# docker/front/Dockerfile, with stub `backend` and `proxy` upstreams that echo
# the headers they receive. Needs Docker.
#
#   bash tools/tests/test_front_client_address.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="$(sed -n 's/^FROM \(nginx:[^ ]*\).*/\1/p' "$ROOT/docker/front/Dockerfile")"
SUBNET_PREFIX="172.31.251"
NET="sitmun-front-test-$$"
OUTER="$SUBNET_PREFIX.10"
OTHER="$SUBNET_PREFIX.11"
work="$(mktemp -d)"
containers=()

cleanup() {
  for c in "${containers[@]}"; do docker rm -f "$c" >/dev/null 2>&1 || true; done
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

front_command() {
  SITMUN_USER_SECRET=x MIDDLEWARE_SECRET=x SITMUN_MBTILES_JOB_HANDLE_SECRET=x \
    docker compose -f "$ROOT/compose.yaml" --env-file /dev/null config front --format json |
    python3 -c 'import json,sys; c=json.load(sys.stdin)["services"]["front"]["command"]; print((c if isinstance(c,str) else c[-1]).replace("$$","$"))'
}

cat >"$work/echo.conf" <<'EOF'
server {
  listen 8080;
  location / {
    default_type text/plain;
    return 200 "xff=$http_x_forwarded_for forwarded=$http_forwarded";
  }
}
EOF

docker network create --subnet "$SUBNET_PREFIX.0/24" "$NET" >/dev/null
echo_name="sitmun-front-test-echo-$$"
containers+=("$echo_name")
docker run -d --name "$echo_name" --network "$NET" --network-alias backend --network-alias proxy \
  -v "$work/echo.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null

cmd="$(front_command)"

start_front() {
  local name="$1" trusted="$2"
  mkdir -p "$work/$name"
  cp "$ROOT/docker/front/config/default.conf.template" "$work/$name/"
  containers+=("$name")
  docker run -d --name "$name" --network "$NET" --ip "$SUBNET_PREFIX.$3" \
    -e PUBLIC_URL_SCHEME=http -e PUBLIC_HOSTNAME=localhost -e PUBLIC_PORT=9000 \
    -e PUBLIC_BASE_PATH=/ -e LOCAL_BASE_PATH=/ -e TRUSTED_PROXIES="$trusted" \
    -v "$work/$name:/etc/nginx/conf.d" "$IMAGE" /bin/sh -c "$cmd" >/dev/null
  for _ in $(seq 1 50); do
    docker exec "$name" wget -qO- http://127.0.0.1/backend/ >/dev/null 2>&1 && return
    sleep 0.2
  done
  docker logs "$name" >&2
  echo "front $name did not start" >&2
  exit 1
}

# Sends a request from a container at address $1 to front $2 and prints what the upstream got.
from() {
  local ip="$1" front="$2" path="$3"
  local name="sitmun-front-test-client-$$-${ip##*.}-$RANDOM"
  docker run --rm --name "$name" --network "$NET" --ip "$ip" "$IMAGE" \
    curl -s -H 'X-Forwarded-For: 203.0.113.7' -H 'Forwarded: for=198.51.100.9' "http://$front$path"
}

fail=0
expect() {
  local label="$1" got="$2" want="$3"
  if [[ "$got" != "$want" ]]; then
    echo "FAIL $label: got '$got', want '$want'" >&2
    fail=1
  else
    echo "ok   $label"
  fi
}

plain="sitmun-front-test-plain-$$"
trusting="sitmun-front-test-trusting-$$"
start_front "$plain" "" 20
start_front "$trusting" "$OUTER" 21

for path in /backend/ /middleware/; do
  expect "no TRUSTED_PROXIES, $path: the peer address, client headers dropped" \
    "$(from "$OUTER" "$plain" "$path")" "xff=$OUTER forwarded="
  expect "TRUSTED_PROXIES=$OUTER, from it, $path: the address it passes on" \
    "$(from "$OUTER" "$trusting" "$path")" "xff=203.0.113.7 forwarded="
  expect "TRUSTED_PROXIES=$OUTER, from another address, $path: the peer address" \
    "$(from "$OTHER" "$trusting" "$path")" "xff=$OTHER forwarded="
done

exit "$fail"
