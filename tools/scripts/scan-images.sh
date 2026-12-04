#!/usr/bin/env bash
# Scan the published front, backend, proxy, and mbtiles images for vulnerabilities on
# linux/amd64 and linux/arm64 with Trivy (#287). Writes <image>-<tag>-<arch>.json and .txt
# into <dir>. Findings never fail the script; a scan that cannot run does.
set -euo pipefail

if [[ $# -ne 2 || -z $1 || -z $2 ]]; then
  echo "usage: tools/scripts/scan-images.sh <tag> <dir>" >&2
  exit 1
fi
tag=$1
mkdir -p "$2"
out=$(cd "$2" && pwd)

trivy_image=ghcr.io/aquasecurity/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb
cache=${TRIVY_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/trivy}
mkdir -p "$cache"

trivy() {
  docker run --rm -e TRIVY_USERNAME -e TRIVY_PASSWORD \
    -v "$cache:/root/.cache/trivy" -v "$out:/out" "$trivy_image" "$@"
}

trivy image --download-db-only --quiet
trivy image --download-java-db-only --quiet

failed=()
for name in front backend proxy mbtiles; do
  for arch in amd64 arm64; do
    report="${name}-${tag}-${arch}"
    if trivy image --quiet --skip-db-update --skip-java-db-update --image-src remote \
      --platform "linux/${arch}" --scanners vuln --format json --output "/out/${report}.json" \
      "ghcr.io/sitmun/${name}:${tag}" &&
      trivy convert --quiet --format table --output "/out/${report}.txt" "/out/${report}.json"; then
      jq -r --arg r "$report" '[.Results[]?.Vulnerabilities[]?.Severity] | group_by(.)
        | map("\(.[0])=\(length)") | "\($r): \(if length == 0 then "none" else join(" ") end)"' \
        "${out}/${report}.json"
    else
      failed+=("$report")
    fi
  done
done

if ((${#failed[@]})); then
  echo "scan did not run: ${failed[*]}" >&2
  exit 1
fi
