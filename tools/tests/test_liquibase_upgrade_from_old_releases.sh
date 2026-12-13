#!/usr/bin/env bash
# Install every SITMUN release as it shipped on one database server and upgrade each with this tree.
#
# Usage: bash tools/tests/test_liquibase_upgrade_from_old_releases.sh postgres-16
#        bash tools/tests/test_liquibase_upgrade_from_old_releases.sh oracle-11 1.2.7 stopped:1.2.9
#
# With only a server, it runs that server's list (see versions_for). Each spec is:
#   <version>           install as shipped, check, upgrade, start the backend
#   patched:<version>   install with the correction an administrator makes by hand
#                       on Oracle before 23ai: boolean literals become 0 and 1, and the
#                       two inserts of the 1.2.9 changeset 22c select `1, 1 ... FROM DUAL`
#   stopped:1.2.9       install 1.2.9 as shipped on Oracle before 23ai, which stops at
#                       changeset 22c, and upgrade what it left
#   refused:<version>   the install may stop partway; the check says CANNOT UPGRADE and
#                       the upgrade says `upgrade to 1.2.8 first` and changes nothing
#   dev:<version>       the development profile of that release (--contexts=dev), refused
#   problems:<version>  break what the check looks for and expect two PROBLEM lines
#   devbuild:fb86bac49  install the oracle profile of development commit fb86bac49, between
#                       1.2.9 and 1.3.0 (22c corrected as in patched: before 23ai), then give
#                       its changelog the rows that build has after the development branch
#                       renamed changesets: 22_* as 26_* (MARK_RAN), 26b, 26c, no 22c, every
#                       FILENAME master.xml. The upgrade must renumber task 32306 to 37 and
#                       delete an orphan translation but keep one with an unknown prefix
#
# One server holds every version: a database each on PostgreSQL, a schema each on
# Oracle. Releases before 1.3.0 are installed by the Liquibase their backend ran;
# 1.3.0 by its published backend image. The upgrade is the Liquibase 4.29 command
# line on the shipped changelog, run twice: the second run must add no changelog
# row. Then this tree's backend starts on the result through the profile master and
# must come up without adding a row.
#
# Before each upgrade it runs docs/upgrade/sql/upgrade-check.<dialect>.sql and
# expects the version it names and its verdict.
#
# Every database gets a log row that points at a user that does not exist. The
# upgrade must keep it: the usage log has no foreign key from 1.3.1 on.
#
# Every database also has a tree node that points at a task. The 1.3.0 upgrade
# narrows that column, which Oracle refuses on a column with values (ORA-01440).
#
# Each version prints `PASS <spec>` or `FAIL <spec>`, and the run ends with the list.
# Liquibase runs in this machine's Docker. On macOS the oracle-11 and oracle-21
# servers run in the Colima oracle-xe profile and are reached through their port.
set -uo pipefail

ENGINE="${1:?usage: postgres-18|postgres-16|postgres-12|oracle-23|oracle-21|oracle-11 [spec...]}"
shift
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STACK="legacy/sitmun-application-stack/sitmun-application-stack"
SHIPPED="$REPO_ROOT/sitmun-backend/src/main/resources/db/changelog"
OUT="$REPO_ROOT/build/upgrade-old-releases/$ENGINE"
NAME="sitmun-upgrade-old-${ENGINE}"
BACKEND_PORT="${SITMUN_BACKEND_PORT:-9011}"
# Host-wide, shared with test_liquibase_upgrade_from_1.2.9.sh: backend port 9011.
LOCK="${SITMUN_UPGRADE_LOCK:-/tmp/sitmun-upgrade-harness.lock}"
DB=(docker)
PASS=0
FAIL=0
RESULTS=()
BACKEND_PID=""
# SITMUN_BACKEND_JAR: a backend jar built from this checkout, so the run skips bootJar.
JAR="${SITMUN_BACKEND_JAR:-}"
BACKEND_CLASSPATH=""
# shellcheck source=SCRIPTDIR/../scripts/backend-liquibase.sh
source "$REPO_ROOT/tools/scripts/backend-liquibase.sh"

ok() { echo "  ✓ $*"; PASS=$((PASS + 1)); }
fail() { echo "  ✗ $*"; FAIL=$((FAIL + 1)); }

# The versions that can exist on each server. What a server cannot hold:
#   1.1.0 to 1.2.1 on Oracle before 23ai: changeset 1 fails (ORA-00984 or ORA-00904)
#     and creates nothing, so there is no database to upgrade (guide note 3).
#   1.2.2 to 1.2.6 on Oracle before 23ai: only as hand-corrected (patched:).
#   1.2.9 on Oracle before 23ai: stopped at 22c, or with 22c corrected by hand.
#   The development profile on Oracle before 23ai: its schema has the same booleans.
versions_for() {
  case "$1" in
    postgres-18|postgres-16|postgres-12)
      echo refused:1.1.0 1.1.1 1.2.0 1.2.1 1.2.2 1.2.3 1.2.4 1.2.5 1.2.6 1.2.7 1.2.8 1.2.9 1.3.0 \
        problems:1.2.6 dev:1.2.6 ;;
    oracle-23)
      echo refused:1.1.0 1.1.1 1.2.0 1.2.1 1.2.2 1.2.3 1.2.4 1.2.5 1.2.6 1.2.7 1.2.8 1.2.9 1.3.0 \
        problems:1.2.6 dev:1.2.6 devbuild:fb86bac49 ;;
    oracle-21|oracle-11)
      echo patched:1.2.2 patched:1.2.3 patched:1.2.4 patched:1.2.5 patched:1.2.6 1.2.7 1.2.8 \
        stopped:1.2.9 patched:1.2.9 1.3.0 problems:1.2.7 devbuild:fb86bac49 ;;
  esac
}

case "$ENGINE" in
  postgres-16) KIND=postgres; IMAGE=postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d; PORT=54370; SPRING=postgres ;;
  postgres-12) KIND=postgres; IMAGE=postgres:12-alpine@sha256:7c8f4870583184ebadf7f17a6513620aac5f365a7938dc6a6911c1d5df2f481a; PORT=54371; SPRING=postgres ;;
  postgres-18) KIND=postgres; IMAGE=postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71; PORT=54372; SPRING=postgres ;;
  oracle-23) KIND=oracle; IMAGE=gvenzl/oracle-free:23-slim@sha256:48a3d9db7fa7c2a2fdbdf5fff7502c93e807349a2d625718fe61668cc3daa844; SERVICE=FREEPDB1; PORT=15340; SPRING=oracle ;;
  oracle-21) KIND=oracle; IMAGE=gvenzl/oracle-xe:21-slim@sha256:ecdf4302ac3d134e1bac5ef6e0c223c2d0f4d4d2b6d551aa79b2346f1ab8f792; SERVICE=XEPDB1; PORT=15341; SPRING=oracle ;;
  oracle-11) KIND=oracle; IMAGE=gvenzl/oracle-xe:11@sha256:d473674de2145270fcf6749aba6145898880f7ff09025584fcc37704e130b5b8; SERVICE=XE; PORT=15342; SPRING=oracle-11 ;;
  *) echo "unknown engine $ENGINE" >&2; exit 2 ;;
esac
# shellcheck disable=SC2046
[[ $# -gt 0 ]] || set -- $(versions_for "$ENGINE")
if [[ "$ENGINE" == oracle-11 || "$ENGINE" == oracle-21 ]] && [[ "$(uname -s)" == "Darwin" ]]; then
  DB=(colima ssh --profile oracle-xe -- sudo docker)
fi
PROFILE=$KIND
mkdir -p "$OUT"

stop_backend() {
  if [[ -n "$BACKEND_PID" ]]; then
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
    BACKEND_PID=""
  fi
}
cleanup() {
  stop_backend
  docker rm -f "$NAME-130" >/dev/null 2>&1
  [[ -n "${SITMUN_UPGRADE_KEEP_DB:-}" ]] || "${DB[@]}" rm -f "$NAME" >/dev/null 2>&1
  rm -rf "$LOCK"
}

if ! mkdir "$LOCK" 2>/dev/null; then
  holder=$(cat "$LOCK/pid" 2>/dev/null || true)
  if [[ -n "$holder" ]] && kill -0 "$holder" 2>/dev/null; then
    echo "another upgrade harness (pid $holder) holds $LOCK; run suites one at a time" >&2
    exit 2
  fi
  rm -rf "$LOCK"
  mkdir "$LOCK" || { echo "cannot take $LOCK" >&2; exit 2; }
fi
echo "$$" >"$LOCK/pid"
trap cleanup EXIT

"${DB[@]}" rm -f "$NAME" >/dev/null 2>&1 || true
if [[ "$KIND" == postgres ]]; then
  "${DB[@]}" run -d --name "$NAME" -p "${PORT}:5432" -e POSTGRES_USER=sitmun3 -e POSTGRES_PASSWORD=sitmun3 "$IMAGE" >/dev/null || exit 2
  for _ in $(seq 1 60); do
    ready=$("${DB[@]}" logs "$NAME" 2>&1 | grep -c "database system is ready to accept connections" || true)
    [[ "$ready" -ge 2 ]] && break
    sleep 1
  done
else
  "${DB[@]}" run -d --name "$NAME" -p "${PORT}:1521" -e ORACLE_PASSWORD=password "$IMAGE" >/dev/null || exit 2
  for _ in $(seq 1 180); do
    "${DB[@]}" logs "$NAME" 2>&1 | grep -q "DATABASE IS READY TO USE" && break
    sleep 5
  done
fi

# create <name>: an empty database (PostgreSQL) or schema (Oracle) for one version.
create() {
  if [[ "$KIND" == postgres ]]; then
    "${DB[@]}" exec "$NAME" psql -U sitmun3 -d postgres -qc "CREATE DATABASE $1" >/dev/null
  else
    printf 'CREATE USER %s IDENTIFIED BY sitmun3;\nGRANT CONNECT, RESOURCE, CREATE VIEW, UNLIMITED TABLESPACE TO %s;\nEXIT\n' "$1" "$1" \
      | "${DB[@]}" exec -i "$NAME" sqlplus -s "system/password@//localhost:1521/${SERVICE}" >/dev/null
  fi
}

# rows <name> <sql>: one line per row.
rows() {
  if [[ "$KIND" == postgres ]]; then
    "${DB[@]}" exec "$NAME" psql -U sitmun3 -d "$1" -tAc "$2" 2>/dev/null
  else
    printf 'SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 400 TRIMOUT ON\n%s;\nEXIT\n' "$2" \
      | "${DB[@]}" exec -i "$NAME" sqlplus -s "$1/sitmun3@//localhost:1521/${SERVICE}" 2>/dev/null \
      | sed 's/[[:space:]]*$//; /^$/d'
  fi
}

# query <name> <sql>: one value.
query() { rows "$1" "$2" | tr -d '[:space:]'; }

# jdbc <name> <host>: the URL of a version's database.
jdbc() {
  if [[ "$KIND" == postgres ]]; then
    echo "jdbc:postgresql://$2:${PORT}/$1"
  else
    echo "jdbc:oracle:thin:@//$2:${PORT}/${SERVICE}"
  fi
}
db_user() { if [[ "$KIND" == postgres ]]; then echo sitmun3; else echo "$1"; fi; }

# liquibase <name> <image tag> <changelog dir> <changelog file> [argument...]
liquibase() {
  local name="$1" version="$2" dir="$3" file="$4"
  shift 4
  local run=(docker run --rm --add-host=host.docker.internal:host-gateway)
  [[ "$ENGINE" == oracle-11 ]] && run+=(-e "JAVA_TOOL_OPTIONS=-Doracle.jdbc.timezoneAsRegion=false")
  "${run[@]}" -v "$dir:/changelog:ro" "liquibase/liquibase:$version" --search-path=/changelog \
    --url="$(jdbc "$name" host.docker.internal)" --username="$(db_user "$name")" --password=sitmun3 \
    --changeLogFile="$file" update "$@"
}

# install_130 <name> <work dir>: boot the published 1.3.0 backend on the empty database.
install_130() {
  local name="$1" work="$2" profiles="prod,$SPRING"
  git -C "$REPO_ROOT" archive v1.3.0 "profiles/$PROFILE" | tar -x -C "$work" || return 1
  docker rm -f "$NAME-130" >/dev/null 2>&1
  docker run -d --name "$NAME-130" --add-host=host.docker.internal:host-gateway \
    -v "$work/profiles/$PROFILE:/usr/src/config:ro" \
    -e SPRING_PROFILES_ACTIVE="$profiles" \
    -e SPRING_DATASOURCE_URL="$(jdbc "$name" host.docker.internal)" \
    -e SPRING_DATASOURCE_USERNAME="$(db_user "$name")" \
    -e SPRING_DATASOURCE_PASSWORD=sitmun3 \
    -e SPRING_LIQUIBASE_CHANGE_LOG=file:/usr/src/config/liquibase/master.xml \
    -e SPRING_LIQUIBASE_CONTEXTS= \
    -e SITMUN_USER_SECRET=ci-db-boot-user-secret-at-least-32-chars \
    -e SITMUN_PROXY_MIDDLEWARE_SECRET=ci-db-boot-middleware-secret-32-chars \
    ghcr.io/sitmun/backend:1.3.0 >/dev/null || return 1
  local status=1
  for _ in $(seq 1 120); do
    if docker exec "$NAME-130" curl -fsS -m 5 http://localhost:8080/api/dashboard/health >/dev/null 2>&1; then
      status=0
      break
    fi
    [[ "$(docker inspect -f '{{.State.Running}}' "$NAME-130")" == "true" ]] || break
    sleep 5
  done
  docker logs "$NAME-130" >"$OUT/$name-install.log" 2>&1
  docker rm -f "$NAME-130" >/dev/null
  return "$status"
}

# correct_22c <liquibase dir>: the two inserts of changeset 22c select `1, 1 ... FROM DUAL`.
correct_22c() {
  local step="$1/changelog/22_add_map_image_task_type.yaml"
  [[ -f "$step" ]] || return 0
  sed -i.bak -E "s/TRUE, TRUE, ('[A-Za-z]+')\$/1, 1, \\1 FROM DUAL/" "$step" && rm -f "$step.bak"
  grep -q "FROM DUAL" "$step"
}

# devbuild_rows <name>: the changelog rows a fb86bac49 install has after the development
# branch moved its changesets 22, 22b and 22c to 26, 26b and 26c.
devbuild_rows() {
  run_sql "$1" "DELETE FROM databasechangelog WHERE id = '22c_document_export_codelists';
UPDATE databasechangelog SET id = '26_document_export_task_type', exectype = 'MARK_RAN' WHERE id = '22_document_export_task_type';
UPDATE databasechangelog SET id = '26_map_image_task_type', exectype = 'MARK_RAN' WHERE id = '22_map_image_task_type';
UPDATE databasechangelog SET id = '26b_map_image_task_type_seq' WHERE id = '22b_map_image_task_type_seq';
INSERT INTO databasechangelog (id, author, filename, dateexecuted, orderexecuted, exectype, description, liquibase, deployment_id)
  SELECT '26c_document_export_codelists', 'sitmun', 'master.xml', CURRENT_TIMESTAMP, MAX(orderexecuted) + 1, 'EXECUTED', 'sql', MAX(liquibase), MAX(deployment_id) FROM databasechangelog;
UPDATE databasechangelog SET filename = 'master.xml';"
}

# install <version> <name> <kind of spec>
install() {
  local version="$1" name="$2" spec_kind="$3" tree="profiles/$PROFILE/liquibase" release=4.31.1 contexts=()
  local work="$OUT/$name"
  rm -rf "$work"
  mkdir -p "$work"
  create "$name"
  if [[ "$version" == 1.3.0 ]]; then
    install_130 "$name" "$work"
    return
  fi
  case "$version" in
    1.1.[01]|1.2.[01]) release=4.33.0; tree=back/backend/config/liquibase; contexts=(--contexts=dev) ;;
  esac
  [[ "$spec_kind" == dev ]] && { tree=profiles/development/backend/liquibase; contexts=(--contexts=dev); }
  local source="$STACK/$version"
  [[ "$spec_kind" == devbuild ]] && source="$version"
  git -C "$REPO_ROOT" archive "$source" "$tree" | tar -x -C "$work" || return 1
  if [[ "$spec_kind" == dev ]]; then
    python3 "$REPO_ROOT/tools/bin/prepare_extracted_liquibase.py" --alias-case "$work/$tree" || return 1
  elif [[ "$version" == 1.2.[2-6] ]]; then
    python3 "$REPO_ROOT/tools/bin/prepare_extracted_liquibase.py" --csv-width "$work/$tree" || return 1
  fi
  if [[ "$spec_kind" == patched ]]; then
    python3 "$REPO_ROOT/tools/bin/prepare_extracted_liquibase.py" --oracle-booleans "$work/$tree" >/dev/null || return 1
    correct_22c "$work/$tree" || return 1
  fi
  [[ "$spec_kind" == devbuild && "$ENGINE" != oracle-23 ]] && { correct_22c "$work/$tree" || return 1; }
  liquibase "$name" "$release" "$work/$tree" master.xml ${contexts[@]+"${contexts[@]}"} >"$OUT/$name-install.log" 2>&1 || return 1
  if [[ "$spec_kind" == devbuild ]]; then
    devbuild_rows "$name" >>"$OUT/$name-install.log" 2>&1
  fi
}

# run_sql <name> <statement;...>
run_sql() {
  if [[ "$KIND" == postgres ]]; then
    "${DB[@]}" exec "$NAME" psql -U sitmun3 -d "$1" -q -v ON_ERROR_STOP=1 -c "$2"
  else
    printf 'WHENEVER SQLERROR EXIT FAILURE\n%s\nCOMMIT;\nEXIT\n' "$2" \
      | "${DB[@]}" exec -i "$NAME" sqlplus -s "$1/sitmun3@//localhost:1521/${SERVICE}"
  fi
}

# upgrade_check <name> [language]: the report of the operator's check script.
upgrade_check() {
  if [[ "$KIND" == postgres ]]; then
    "${DB[@]}" exec -i "$NAME" psql -U sitmun3 -d "$1" -q ${2:+-v language="$2"} \
      <"$REPO_ROOT/docs/upgrade/sql/upgrade-check.postgresql.sql" 2>&1
  else
    "${DB[@]}" exec -i "$NAME" sh -c 'cat > /tmp/upgrade-check.sql' <"$REPO_ROOT/docs/upgrade/sql/upgrade-check.oracle.sql"
    "${DB[@]}" exec "$NAME" sqlplus -s "$1/sitmun3@//localhost:1521/${SERVICE}" @/tmp/upgrade-check.sql ${2:+"$2"} 2>&1
  fi
}

# expect_check <label> <report> <text>...: every text is in the report.
expect_check() {
  local label="$1" report="$2" text
  shift 2
  for text in "$@"; do
    if ! grep -qF -- "$text" <<<"$report"; then
      fail "$label: the check does not say '$text'"
      printf '%s\n' "$report" | sed 's/^/      /'
      return
    fi
  done
  ok "$label: the check says '$*'"
}

log_foreign_keys() {
  if [[ "$KIND" == postgres ]]; then
    query "$1" "SELECT COUNT(*) FROM pg_constraint WHERE conrelid = 'stm_log'::regclass AND contype = 'f'"
  else
    query "$1" "SELECT COUNT(*) FROM user_constraints WHERE table_name = 'STM_LOG' AND constraint_type = 'R'"
  fi
}

changelog_csv() {
  rows "$1" "SELECT id||','||author||','||filename||','||md5sum||','||orderexecuted FROM databasechangelog ORDER BY orderexecuted"
}

# ensure_jar: the backend jar, built once when SITMUN_BACKEND_JAR is not set.
ensure_jar() {
  [[ -n "$JAR" ]] && return 0
  echo "── Build backend jar ──"
  (cd "$REPO_ROOT" && ./gradlew --no-daemon -q :sitmun-backend:bootJar) || { fail "bootJar failed"; return 1; }
  JAR=$(ls -t "$REPO_ROOT"/sitmun-backend/build/libs/*.jar | grep -v -- '-plain\.jar$' | head -1)
}

# upgrade <name> <run> <language>: the shipped changelog with this tree's backend Liquibase, whose
# Java custom changes the liquibase/liquibase image cannot load.
upgrade() {
  ensure_jar || return 1
  if [[ -z "$BACKEND_CLASSPATH" ]]; then
    BACKEND_CLASSPATH=$(backend_classpath "$JAR" "$OUT/backend") || return 1
  fi
  local tool_options=""
  [[ "$ENGINE" == oracle-11 ]] && tool_options=-Doracle.jdbc.timezoneAsRegion=false
  JAVA_TOOL_OPTIONS="$tool_options" backend_liquibase "$BACKEND_CLASSPATH" update \
    "$(jdbc "$1" localhost)" "$(db_user "$1")" sitmun3 "$SHIPPED" db.changelog-master.yaml \
    "upgrade.defaultLanguage=${3:-en}" >"$OUT/$1-upgrade-$2.log" 2>&1
}

# boot <name> <language>: this tree's backend through the profile master, as an operator starts it.
boot() {
  local name="$1" language="$2"
  ensure_jar || return 1
  SITMUN_USER_SECRET='ci-db-boot-user-secret-at-least-32-chars' \
  SITMUN_PROXY_MIDDLEWARE_SECRET='ci-db-boot-middleware-secret-32-chars' \
  SPRING_PROFILES_ACTIVE="$SPRING" \
  SPRING_CONFIG_ADDITIONAL_LOCATION="file:${REPO_ROOT}/profiles/${PROFILE}/" \
  SPRING_DATASOURCE_URL="$(jdbc "$name" 127.0.0.1)" \
  SPRING_DATASOURCE_USERNAME="$(db_user "$name")" \
  SPRING_DATASOURCE_PASSWORD=sitmun3 \
  SPRING_LIQUIBASE_CHANGE_LOG="file:${REPO_ROOT}/profiles/${PROFILE}/liquibase/master.xml" \
  SITMUN_UPGRADE_DEFAULT_LANGUAGE="$language" \
  SERVER_PORT="$BACKEND_PORT" \
    java -Duser.timezone=Etc/UTC -jar "$JAR" >"$OUT/$name-backend.log" 2>&1 &
  BACKEND_PID=$!
  local status=1
  for _ in $(seq 1 90); do
    if curl -fsS -m 5 "http://localhost:${BACKEND_PORT}/api/dashboard/health" >/dev/null 2>&1; then
      status=0
      break
    fi
    kill -0 "$BACKEND_PID" 2>/dev/null || break
    sleep 5
  done
  stop_backend
  return "$status"
}

# run_spec <spec>: install, check, and upgrade one version.
run_spec() {
  local spec="$1" kind=plain version="${1#*:}"
  [[ "$spec" == *:* ]] && kind="${spec%%:*}"
  local name
  name="r$(printf '%s' "$version" | tr -c '0-9' '_')"
  # Its own database, so a version can be listed several ways.
  [[ "$kind" != plain ]] && name="${name}${kind:0:2}"
  echo "── $ENGINE: $spec ──"
  install "$version" "$name" "$kind"
  local installed_status=$?
  if [[ "$kind" == stopped ]]; then
    if [[ "$installed_status" != 0 ]] && grep -q "22c_document_export_codelists" "$OUT/$name-install.log"; then
      ok "$version stopped at changeset 22c"
    else
      fail "$version did not stop at changeset 22c (exit $installed_status); see $OUT/$name-install.log"
      return
    fi
  elif [[ "$installed_status" != 0 && "$kind" != refused ]]; then
    fail "$version did not install: $(grep -m1 -E 'Primary Reason|ORA-[0-9]+|ERROR' "$OUT/$name-install.log" | cut -c1-200)"
    return
  fi
  local installed language=en
  case "$kind:$version" in
    stopped:1.2.9) installed="1.2.9, whose install stopped at changeset 22c" ;;
    devbuild:*) installed="1.2.9" ;;
    *:1.2.[2-7]) installed="1.2.2 to 1.2.7" ;;
    *:1.1.0) installed="1.1.0, not fully installed" ;;
    *:1.1.*|*:1.2.[01]) installed="1.1.1 to 1.2.1" ;;
    *:1.3.0) installed="1.3.0 or later" ;;
    *) installed="$version" ;;
  esac
  # The demo data of 1.1.1 to 1.2.1 has its own default language.
  [[ "$installed" == "1.1.1 to 1.2.1" ]] && language=$(query "$name" "SELECT cnf_value FROM stm_conf WHERE cnf_name = 'language.default'")
  if [[ "$kind" == problems ]]; then
    local no=false
    [[ "$KIND" == oracle ]] && no=0
    run_sql "$name" "INSERT INTO stm_geoinfo (geo_id, geo_name, geo_layers, geo_queryabl, geo_queryact, geo_styuseall, geo_blocked) VALUES (999001, 'a', 'l', $no, $no, $no, $no);
INSERT INTO stm_geoinfo (geo_id, geo_name, geo_layers, geo_queryabl, geo_queryact, geo_styuseall, geo_blocked) VALUES (999002, 'b', 'l', $no, $no, $no, $no);
INSERT INTO stm_sty_gi (sgi_id, sgi_name, sgi_default, sgi_giid) VALUES (999001, 's', $no, 999001);
UPDATE stm_geoinfo SET geo_styid = 999001 WHERE geo_id IN (999001, 999002);
DELETE FROM stm_conf WHERE cnf_name = 'language.default';" >"$OUT/$name-problems.log" 2>&1 \
      || { fail "$version: could not prepare the problems; see $OUT/$name-problems.log"; return; }
    expect_check "$version with problems" "$(upgrade_check "$name" en)" "Installed version:  $installed" \
      "Default language:   PROBLEM" "layers 999001, 999002 share a style" "NOT READY. Fix the 2 PROBLEM"
    return
  fi
  local refused=""
  [[ "$kind" == refused || "$kind" == dev ]] && refused=1
  if [[ -n "$refused" ]]; then
    expect_check "$spec" "$(upgrade_check "$name" en)" "RESULT: CANNOT UPGRADE"
  elif [[ "$version" == 1.3.0 ]]; then
    expect_check "$version" "$(upgrade_check "$name" en)" "Installed version:  $installed" "RESULT: READY"
  else
    expect_check "$version" "$(upgrade_check "$name" "$language")" "Installed version:  $installed" "RESULT: READY"
    expect_check "$version without a language" "$(upgrade_check "$name")" "the database says \"$language\"" "NOT READY. Fix the 1 PROBLEM"
  fi
  local foreign_keys="" task_nodes installed_rows=""
  if [[ -z "$refused" ]]; then
    if [[ "$version" == 1.3.0 ]]; then
      installed_rows=$(changelog_csv "$name")
      local fixture="$REPO_ROOT/sitmun-backend/src/test/resources/db/databasechangelog/1.3.0/${ENGINE}.csv"
      if [[ -f "$fixture" ]]; then
        if [[ "$(printf 'id,author,filename,md5sum,orderexecuted\n%s' "$installed_rows")" == "$(cat "$fixture")" ]]; then
          ok "1.3.0 changelog matches $(basename "$fixture")"
        else
          fail "1.3.0 changelog differs from $(basename "$fixture")"
        fi
      fi
    fi
    foreign_keys=$(log_foreign_keys "$name")
    # 1.2.9 and 1.3.0 have the keys, so their log cannot hold such a row.
    [[ "$foreign_keys" == 0 ]] && run_sql "$name" "INSERT INTO stm_log (log_id, log_userid) VALUES (999001, 999999);" >/dev/null 2>&1
    if [[ "$installed" != "1.1.1 to 1.2.1" ]]; then
      run_sql "$name" "INSERT INTO stm_tree (tre_id, tre_name) VALUES (999001, 'upgrade test');
INSERT INTO stm_tree_nod (tno_id, tno_name, tno_treeid, tno_taskid) VALUES (999001, 'task node', 999001, 1);" >"$OUT/$name-task-node.log" 2>&1 \
        || fail "$version: could not add a task tree node; see $OUT/$name-task-node.log"
    fi
    task_nodes=$(query "$name" "SELECT COUNT(*) FROM stm_tree_nod WHERE tno_taskid IS NOT NULL")
  fi
  if [[ "$kind" == devbuild ]]; then
    [[ "$(query "$name" "SELECT COUNT(*) FROM stm_task WHERE tas_id = 32306")" == 1 ]] \
      || fail "$spec: the install has no task 32306"
    run_sql "$name" "INSERT INTO stm_translation (tra_id, tra_eleid, tra_column, tra_lanid, tra_name) VALUES (999001, 999999, 'CartographyStyle.title', 1, 'orphan');
INSERT INTO stm_translation (tra_id, tra_eleid, tra_column, tra_lanid, tra_name) VALUES (999002, 999999, 'Unknown.title', 1, 'unknown prefix');" >"$OUT/$name-translations.log" 2>&1 \
      || fail "$spec: could not add the translations; see $OUT/$name-translations.log"
  fi
  local before after status
  before=$(query "$name" "SELECT COUNT(*) FROM databasechangelog")
  upgrade "$name" 1 "$language"
  status=$?
  after=$(query "$name" "SELECT COUNT(*) FROM databasechangelog")
  if [[ -n "$refused" ]]; then
    if [[ "$status" != 0 && "$before" == "$after" ]] && grep -q "upgrade to 1.2.8 first" "$OUT/$name-upgrade-1.log"; then
      ok "$spec refused with 'upgrade to 1.2.8 first'; changelog stayed at $after rows"
    else
      fail "$spec refusal: exit $status, changelog rows $before -> $after"
    fi
    return
  fi
  if [[ "$status" != 0 ]]; then
    fail "$version upgrade stopped: $(grep -m1 -E 'Exception|ORA-[0-9]+' "$OUT/$name-upgrade-1.log" | cut -c1-200)"
    return
  fi
  ok "$version upgraded; changelog rows $before -> $after"
  if [[ "$version" == 1.3.0 ]]; then
    local missing
    missing=$(comm -23 <(sort <<<"$installed_rows") <(changelog_csv "$name" | sort))
    if [[ -z "$missing" ]]; then
      ok "1.3.0: every changeset row kept its checksum"
    else
      fail "1.3.0 changeset rows changed or removed: $(head -3 <<<"$missing" | tr '\n' ' ')"
    fi
  else
    local hop skipped
    hop=$(query "$name" "SELECT COUNT(*) FROM databasechangelog WHERE id LIKE 'upgrade-1.2.9-to-1.3.0-%'")
    skipped=$(query "$name" "SELECT COUNT(*) FROM databasechangelog WHERE id LIKE 'upgrade-1.2.9-to-1.3.0-%' AND exectype <> 'EXECUTED'")
    if [[ "$hop" -gt 0 && "$skipped" == 0 ]]; then
      ok "$version ran all $hop 1.2.9 to 1.3.0 steps"
    else
      fail "$version 1.2.9 to 1.3.0 steps=$hop not EXECUTED=$skipped"
    fi
  fi
  local kept
  kept=$(query "$name" "SELECT COUNT(*) FROM stm_log WHERE log_id = 999001 AND log_userid = 999999")
  if [[ "$(log_foreign_keys "$name")" == 0 && ( "$foreign_keys" != 0 || "$kept" == 1 ) ]]; then
    ok "$version: STM_LOG has no foreign key${kept:+, and $kept row still points at a deleted user}"
  else
    fail "$version: STM_LOG foreign keys=$(log_foreign_keys "$name") rows kept=$kept"
  fi
  local kept_nodes width=10
  kept_nodes=$(query "$name" "SELECT COUNT(*) FROM stm_tree_nod WHERE tno_taskid IS NOT NULL")
  [[ "$KIND" == oracle ]] && width=$(query "$name" "SELECT data_precision FROM user_tab_columns WHERE table_name = 'STM_TREE_NOD' AND column_name = 'TNO_TASKID'")
  if [[ "$task_nodes" -gt 0 && "$kept_nodes" == "$task_nodes" && "$width" == 10 ]]; then
    ok "$version: its $kept_nodes tree nodes still point at their task"
  else
    fail "$version: tree nodes with a task $task_nodes -> $kept_nodes, TNO_TASKID precision $width"
  fi
  if [[ "$kind" == devbuild ]]; then
    local renumbered translations
    renumbered=$(rows "$name" "SELECT COUNT(*) || ' ' || MAX(CASE WHEN tas_id = 37 THEN tas_name END) FROM stm_task WHERE tas_id IN (37, 32306)")
    if [[ "$renumbered" == "1 More Info Advanced" ]]; then
      ok "$spec: task 32306 is now task 37 More Info Advanced"
    else
      fail "$spec: tasks 37 and 32306 are '$renumbered'"
    fi
    translations=$(query "$name" "SELECT COUNT(CASE WHEN tra_id = 999001 THEN 1 END) || ':' || COUNT(CASE WHEN tra_id = 999002 THEN 1 END) FROM stm_translation")
    if [[ "$translations" == 0:1 ]]; then
      ok "$spec: the orphan translation is gone and the one with an unknown prefix kept"
    else
      fail "$spec: rows left of the orphan and unknown-prefix translations: $translations"
    fi
  fi
  expect_check "$version after the upgrade" "$(upgrade_check "$name" "$language")" "Installed version:  1.3.0 or later" "RESULT: READY"
  upgrade "$name" 2 "$language"
  status=$?
  local second
  second=$(query "$name" "SELECT COUNT(*) FROM databasechangelog")
  if [[ "$status" == 0 && "$second" == "$after" ]]; then
    ok "$version second run added no changelog row ($second)"
  else
    fail "$version second run: exit $status, changelog rows $after -> $second"
  fi
  if boot "$name" "$language"; then
    local booted
    booted=$(query "$name" "SELECT COUNT(*) FROM databasechangelog")
    if [[ "$booted" == "$second" ]]; then
      ok "$version: the backend started through the profile master and added no changelog row"
    else
      fail "$version: the backend start changed changelog rows $second -> $booted"
    fi
  else
    fail "$version: the backend did not come up; see $OUT/$name-backend.log"
  fi
}

for spec in "$@"; do
  failed_before=$FAIL
  run_spec "$spec"
  if [[ "$FAIL" == "$failed_before" ]]; then
    RESULTS+=("PASS $spec")
  else
    RESULTS+=("FAIL $spec")
  fi
  echo "${RESULTS[${#RESULTS[@]}-1]} on $ENGINE"
done

echo ""
echo "── $ENGINE ──"
printf '  %s\n' "${RESULTS[@]}"
printf " Results: %d passed, %d failed\n" "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
