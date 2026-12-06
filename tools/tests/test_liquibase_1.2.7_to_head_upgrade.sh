#!/usr/bin/env bash
# test_liquibase_1.2.7_to_head_upgrade.sh
# Upgrade paths:
#   postgres|oracle|both     — 1.2.7 → 1.2.8 (checksum fail) → HEAD
#   postgres-from X.Y.Z      — tag → HEAD (postgres profile)
#   oracle-from X.Y.Z        — tag → HEAD (oracle profile)
#   dev-postgres-from X.Y.Z  — tag → HEAD (development profile, --contexts=dev, postgres)
#   dev-oracle-from X.Y.Z    — tag → HEAD (development profile, --contexts=dev, oracle)
#   all                      — the 1.2.7/1.2.8 checksum paths + a curated from-set
#   matrix                   — all four from-paths for every tag 1.2.3 through 1.2.8
#
# Usage:
#   bash tools/tests/test_liquibase_1.2.7_to_head_upgrade.sh postgres
#   bash tools/tests/test_liquibase_1.2.7_to_head_upgrade.sh postgres-from 1.2.6
#   bash tools/tests/test_liquibase_1.2.7_to_head_upgrade.sh dev-postgres-from 1.2.3
#   bash tools/tests/test_liquibase_1.2.7_to_head_upgrade.sh matrix

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TAG_127=legacy/sitmun-application-stack/sitmun-application-stack/1.2.7
TAG_128=legacy/sitmun-application-stack/sitmun-application-stack/1.2.8
TARGET="${1:-both}"

# Issue #74: set SITMUN_ORACLE_IMAGE=gvenzl/oracle-xe:21-slim to run an upgrade
# path against a pre-23ai server. That image is amd64 only. Pre-23ai startup is
# slower, hence the larger default wait.
# SITMUN_POSTGRES_IMAGE selects the PostgreSQL server (default postgres:16-alpine).
ORACLE_IMAGE="${SITMUN_ORACLE_IMAGE:-gvenzl/oracle-free:23-slim@sha256:48a3d9db7fa7c2a2fdbdf5fff7502c93e807349a2d625718fe61668cc3daa844}"
ORACLE_WAIT_TRIES="${SITMUN_ORACLE_WAIT_TRIES:-150}"
POSTGRES_IMAGE="${SITMUN_POSTGRES_IMAGE:-postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d}"

PASS=0
FAIL=0

ok()   { echo "  ✓ $*"; PASS=$((PASS+1)); }
fail() { echo "  ✗ $*"; FAIL=$((FAIL+1)); }

# Liquibase CLI has no application classpath. Copy the shipped changelog beside
# the development master and point the include at that copy.
overlay_shipped_changelog() {
  local dest="$1"
  mkdir -p "$dest/db/changelog"
  cp -R "$REPO_ROOT/sitmun-backend/src/main/resources/db/changelog/." "$dest/db/changelog/"
  python3 - "$dest/master.xml" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
path.write_text(path.read_text().replace(
    '<include file="classpath:/db/changelog/db.changelog-master.yaml"/>',
    '<include file="db/changelog/db.changelog-master.yaml" relativeToChangelogFile="true"/>',
))
PY
}

assert_eq() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    ok "$label: '$actual'"
  else
    fail "$label: expected '$expected', got '$actual'"
  fi
}

assert_ne() {
  local label="$1" unexpected="$2" actual="$3"
  if [[ "$actual" != "$unexpected" ]]; then
    ok "$label: '$actual' (not '$unexpected')"
  else
    fail "$label: got unexpected '$actual'"
  fi
}

extract_tag_liquibase() {
  local tag="$1" profile="$2" dest="$3"
  rm -rf "$dest"
  mkdir -p "$dest"
  git -C "$REPO_ROOT" archive "$tag" "profiles/$profile/liquibase" | tar -x -C "$dest"
  # archive lays out profiles/<profile>/liquibase/...
  echo "$dest/profiles/$profile/liquibase"
}

PREPARE_LB="$REPO_ROOT/tools/bin/prepare_extracted_liquibase.py"

quote_csv_embedded_commas() {
  python3 "$PREPARE_LB" --csv-width "$1"
}

alias_csv_case() {
  python3 "$PREPARE_LB" --alias-case "$1"
}

print_lb_snippet() {
  # A tag → HEAD upgrade runs well over 40 changesets; keep the whole tail
  # visible so a reviewer can see which changelogs ran.
  echo "$LB_OUTPUT" | grep -E "^(Running Changeset|UPDATE SUMMARY|Run:|Previously|Liquibase command|ERROR|Validation)" | head -150 || true
}

print_lb_errors() {
  echo "$LB_OUTPUT" | grep -i "error\|exception\|failed\|checksum" | head -30 || true
}

stack_tag() {
  echo "legacy/sitmun-application-stack/sitmun-application-stack/$1"
}

# True if $1 is strictly less than $2 using semantic version ordering (sort -V).
# Uses sort -V so "1.2.10" > "1.2.7" rather than the lexicographic "<" which gets it wrong.
version_lt() {
  [[ "$1" != "$2" && "$(printf '%s\n' "$1" "$2" | sort -V | head -1)" == "$1" ]]
}

oracle_wait_line() {
  /usr/bin/printf '%s\n' "$1"
}

# gvenzl applies ORACLE_DATABASE on XE 18c and later. 11g has no PDB; its service is XE.
oracle_service_name() {
  if [[ "${SITMUN_ORACLE_VERSION:-}" == "11" ]]; then
    echo "XE"
  else
    echo "$DB"
  fi
}

wait_for_oracle() {
  local i result note service
  service=$(oracle_service_name)
  for i in $(seq 1 "$ORACLE_WAIT_TRIES"); do
    result=$(docker exec "$CONTAINER" bash -c "
      printf 'SET HEADING OFF FEEDBACK OFF PAGESIZE 0 TRIMOUT ON;\nSELECT 42 FROM DUAL;\nEXIT;\n' \
      | sqlplus -s ${DB_USER}/${DB_PASS}@//localhost:1521/${service} 2>/dev/null
    " 2>/dev/null | tr -d ' \n\r\t' || true)
    if [[ -n "$result" ]]; then
      note="probe=${result}"
    else
      note="probe returned nothing"
    fi
    if [[ "$result" == "42" ]]; then
      oracle_wait_line "  Waiting for Oracle image=${ORACLE_IMAGE} service=${service} attempt ${i}/${ORACLE_WAIT_TRIES} ${note} ready."
      break
    fi
    oracle_wait_line "  Waiting for Oracle image=${ORACLE_IMAGE} service=${service} attempt ${i}/${ORACLE_WAIT_TRIES} ${note}"
    sleep 3
    if [[ $i -eq "$ORACLE_WAIT_TRIES" ]]; then
      oracle_wait_line "  TIMEOUT"
      docker logs --tail 80 "$CONTAINER" || true
      fail "Oracle container failed to become ready"
      return 1
    fi
  done
}

# ── PostgreSQL ────────────────────────────────────────────────────────────────

run_postgres() {
  local CONTAINER=sitmun_upgrade_pg
  local NETWORK=sitmun_upgrade_pg_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local TMP
  TMP=$(mktemp -d)
  local LB_127 LB_128 LB_HEAD
  LB_127=$(extract_tag_liquibase "$TAG_127" postgres "$TMP/127")
  LB_128=$(extract_tag_liquibase "$TAG_128" postgres "$TMP/128")
  LB_HEAD="$REPO_ROOT/profiles/postgres/liquibase"

  liquibase_pg() {
    local label="$1" changelog_dir="$2"
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:postgresql://$CONTAINER:5432/$DB" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      update 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  psql_q() {
    docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DB" -t -c "$1" 2>/dev/null | tr -d ' \n'
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " PostgreSQL: 1.2.7 → 1.2.8 (fail) → HEAD fix"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker run -d --name "$CONTAINER" --network "$NETWORK" \
    -e POSTGRES_DB="$DB" \
    -e POSTGRES_USER="$DB_USER" \
    -e POSTGRES_PASSWORD="$DB_PASS" \
    "$POSTGRES_IMAGE"

  echo -n "  Waiting for Postgres"
  for _ in $(seq 1 40); do
    if docker exec "$CONTAINER" pg_isready -U "$DB_USER" -d "$DB" -q 2>/dev/null; then
      echo " ready."
      break
    fi
    sleep 1
    echo -n "."
  done

  echo ""
  echo "════ PHASE 1: apply $TAG_127 ════"
  liquibase_pg "1.2.7" "$LB_127"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase 1.2.7 succeeded"
  else
    fail "Phase1 Liquibase 1.2.7 failed (exit $LB_RC)"
    print_lb_errors
  fi

  P1_MD5=$(psql_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  P1_ROWS=$(psql_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  P1_TNO=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_tree_nod' AND column_name='tno_default';")
  P1_ATR=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_app_tree' AND column_name='atr_id';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$P1_MD5"
  assert_eq "Phase1 TNO_DEFAULT absent" "0" "$P1_TNO"
  assert_eq "Phase1 ATR_ID absent" "0" "$P1_ATR"
  ok "Phase1 DATABASECHANGELOG rows=$P1_ROWS md5=$P1_MD5"

  echo ""
  echo "════ PHASE 2: apply $TAG_128 (expect FAIL, no DB change) ════"
  liquibase_pg "1.2.8" "$LB_128"
  if [[ $LB_RC -ne 0 ]]; then
    ok "Phase2 Liquibase 1.2.8 failed as expected (exit $LB_RC)"
  else
    fail "Phase2 Liquibase 1.2.8 unexpectedly succeeded"
  fi
  if echo "$LB_OUTPUT" | grep -qi "checksum\|Validation Failed\|validCheckSum"; then
    ok "Phase2 failure mentions checksum/validation"
  else
    fail "Phase2 failure did not mention checksum/validation"
    echo "$LB_OUTPUT" | tail -30
  fi

  P2_MD5=$(psql_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  P2_ROWS=$(psql_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  P2_TNO=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_tree_nod' AND column_name='tno_default';")
  P2_ATR=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_app_tree' AND column_name='atr_id';")
  assert_eq "Phase2 sitmun:1 MD5SUM unchanged" "$P1_MD5" "$P2_MD5"
  assert_eq "Phase2 DATABASECHANGELOG rows unchanged" "$P1_ROWS" "$P2_ROWS"
  assert_eq "Phase2 TNO_DEFAULT still absent" "0" "$P2_TNO"
  assert_eq "Phase2 ATR_ID still absent" "0" "$P2_ATR"

  echo ""
  echo "════ PHASE 3: apply HEAD working-tree fix ════"
  liquibase_pg "HEAD fix" "$LB_HEAD"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase3 Liquibase HEAD fix succeeded"
  else
    fail "Phase3 Liquibase HEAD fix failed (exit $LB_RC)"
    print_lb_errors
  fi
  if echo "$LB_OUTPUT" | grep -q "Running Changeset:.*01_schema.postgresql.sql::1::sitmun"; then
    fail "Phase3 re-ran sitmun:1 (should only validate)"
  else
    ok "Phase3 did not re-run sitmun:1"
  fi
  if echo "$LB_OUTPUT" | grep -q "19-add-tno-default-postgresql"; then
    ok "Phase3 ran 19-add-tno-default-postgresql"
  else
    fail "Phase3 did not run 19-add-tno-default-postgresql"
  fi
  if echo "$LB_OUTPUT" | grep -q "20_application_tree_order_postgresql"; then
    ok "Phase3 ran 20_application_tree_order_postgresql"
  else
    fail "Phase3 did not run 20_application_tree_order_postgresql"
  fi

  P3_TNO=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_tree_nod' AND column_name='tno_default';")
  P3_ATR=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_app_tree' AND column_name='atr_id';")
  P3_ATR_ORD=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_app_tree' AND column_name='atr_order';")
  P3_ATR_SEQ=$(psql_q "SELECT COUNT(*) FROM STM_SEQUENCE WHERE SEQ_NAME='ATR_ID';")
  P3_ROWS=$(psql_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  assert_eq "Phase3 TNO_DEFAULT present" "1" "$P3_TNO"
  assert_eq "Phase3 ATR_ID present" "1" "$P3_ATR"
  assert_eq "Phase3 ATR_ORDER present" "1" "$P3_ATR_ORD"
  assert_eq "Phase3 ATR_ID sequence present" "1" "$P3_ATR_SEQ"
  assert_ne "Phase3 DATABASECHANGELOG grew" "$P1_ROWS" "$P3_ROWS"

  echo ""
  echo "── Postgres teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

run_postgres_from() {
  local version="$1"
  local tag
  tag=$(stack_tag "$version")
  local CONTAINER=sitmun_upgrade_pg_from
  local NETWORK=sitmun_upgrade_pg_from_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local TMP
  TMP=$(mktemp -d)
  local LB_SRC LB_HEAD
  LB_SRC=$(extract_tag_liquibase "$tag" postgres "$TMP/src")
  if version_lt "$version" "1.2.7"; then
    quote_csv_embedded_commas "$LB_SRC"
  fi
  LB_HEAD="$REPO_ROOT/profiles/postgres/liquibase"

  liquibase_pg() {
    local label="$1" changelog_dir="$2"
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:postgresql://$CONTAINER:5432/$DB" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      update 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  psql_q() {
    docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DB" -t -A -c "$1" 2>/dev/null | tr -d ' \n'
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " PostgreSQL: $tag → HEAD"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker run -d --name "$CONTAINER" --network "$NETWORK" \
    -e POSTGRES_DB="$DB" \
    -e POSTGRES_USER="$DB_USER" \
    -e POSTGRES_PASSWORD="$DB_PASS" \
    "$POSTGRES_IMAGE"

  echo -n "  Waiting for Postgres"
  for _ in $(seq 1 40); do
    if docker exec "$CONTAINER" pg_isready -U "$DB_USER" -d "$DB" -q 2>/dev/null; then
      echo " ready."
      break
    fi
    sleep 1
    echo -n "."
  done

  echo ""
  echo "════ PHASE 1: apply $tag ════"
  liquibase_pg "$version" "$LB_SRC"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase $version succeeded"
  else
    fail "Phase1 Liquibase $version failed (exit $LB_RC)"
    print_lb_errors
  fi
  SRC_MD5=$(psql_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$SRC_MD5"
  ok "Phase1 md5=$SRC_MD5"

  echo ""
  echo "════ PHASE 2: apply HEAD ════"
  liquibase_pg "HEAD" "$LB_HEAD"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase2 Liquibase HEAD succeeded"
  else
    fail "Phase2 Liquibase HEAD failed (exit $LB_RC)"
    print_lb_errors
  fi
  if echo "$LB_OUTPUT" | grep -qi "Validation Failed\|checksum"; then
    fail "Phase2 reported checksum validation failure"
  else
    ok "Phase2 no checksum validation failure"
  fi
  if echo "$LB_OUTPUT" | grep -q "Running Changeset:.*01_schema.postgresql.sql::1::sitmun"; then
    fail "Phase2 re-ran sitmun:1"
  else
    ok "Phase2 did not re-run sitmun:1"
  fi
  P2_TNO=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_tree_nod' AND column_name='tno_default';")
  P2_ATR=$(psql_q "SELECT COUNT(*) FROM information_schema.columns WHERE table_name='stm_app_tree' AND column_name='atr_id';")
  P2_SEQ=$(psql_q "SELECT COUNT(*) FROM STM_SEQUENCE;")
  assert_eq "Phase2 TNO_DEFAULT present" "1" "$P2_TNO"
  assert_eq "Phase2 ATR_ID present" "1" "$P2_ATR"
  assert_ne "Phase2 STM_SEQUENCE nonempty" "0" "$P2_SEQ"

  echo ""
  echo "── Postgres-from teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

# ── Oracle ────────────────────────────────────────────────────────────────────

run_oracle() {
  local CONTAINER=sitmun_upgrade_ora
  local NETWORK=sitmun_upgrade_ora_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local ORACLE_PWD=password
  local TMP
  TMP=$(mktemp -d)
  local LB_127 LB_128 LB_HEAD
  LB_127=$(extract_tag_liquibase "$TAG_127" oracle "$TMP/127")
  LB_128=$(extract_tag_liquibase "$TAG_128" oracle "$TMP/128")
  LB_HEAD="$REPO_ROOT/profiles/oracle/liquibase"

  liquibase_ora() {
    local label="$1" changelog_dir="$2"
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:oracle:thin:@//$CONTAINER:1521/$DB" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      update 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  sqlplus_q() {
    local sql="$1"
    docker exec -i "$CONTAINER" bash 2>/dev/null << DOCKEREOF | tr -d ' \n\r\t'
printf '%s\n' "SET HEADING OFF FEEDBACK OFF PAGESIZE 0 TRIMOUT ON" "${sql}" "EXIT" \
  | sqlplus -s ${DB_USER}/${DB_PASS}@//localhost:1521/${DB} 2>/dev/null
DOCKEREOF
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " Oracle: 1.2.7 → 1.2.8 (fail) → HEAD fix"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker pull "$ORACLE_IMAGE"
  docker run -d --name "$CONTAINER" --network "$NETWORK" \
    -e ORACLE_PASSWORD="$ORACLE_PWD" \
    -e APP_USER="$DB_USER" \
    -e APP_USER_PASSWORD="$DB_PASS" \
    -e ORACLE_DATABASE="$DB" \
    "$ORACLE_IMAGE"

  wait_for_oracle || return 1

  echo ""
  echo "════ PHASE 1: apply $TAG_127 ════"
  liquibase_ora "1.2.7" "$LB_127"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase 1.2.7 succeeded"
  else
    fail "Phase1 Liquibase 1.2.7 failed (exit $LB_RC)"
    print_lb_errors
  fi

  P1_MD5=$(sqlplus_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  P1_ROWS=$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  P1_TNO=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_TREE_NOD' AND COLUMN_NAME='TNO_DEFAULT';")
  P1_ATR=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_APP_TREE' AND COLUMN_NAME='ATR_ID';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$P1_MD5"
  assert_eq "Phase1 TNO_DEFAULT absent" "0" "$P1_TNO"
  assert_eq "Phase1 ATR_ID absent" "0" "$P1_ATR"
  ok "Phase1 DATABASECHANGELOG rows=$P1_ROWS md5=$P1_MD5"

  echo ""
  echo "════ PHASE 2: apply $TAG_128 (expect FAIL, no DB change) ════"
  liquibase_ora "1.2.8" "$LB_128"
  if [[ $LB_RC -ne 0 ]]; then
    ok "Phase2 Liquibase 1.2.8 failed as expected (exit $LB_RC)"
  else
    fail "Phase2 Liquibase 1.2.8 unexpectedly succeeded"
  fi
  if echo "$LB_OUTPUT" | grep -qi "checksum\|Validation Failed\|validCheckSum"; then
    ok "Phase2 failure mentions checksum/validation"
  else
    fail "Phase2 failure did not mention checksum/validation"
    echo "$LB_OUTPUT" | tail -30
  fi

  P2_MD5=$(sqlplus_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  P2_ROWS=$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  P2_TNO=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_TREE_NOD' AND COLUMN_NAME='TNO_DEFAULT';")
  P2_ATR=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_APP_TREE' AND COLUMN_NAME='ATR_ID';")
  assert_eq "Phase2 sitmun:1 MD5SUM unchanged" "$P1_MD5" "$P2_MD5"
  assert_eq "Phase2 DATABASECHANGELOG rows unchanged" "$P1_ROWS" "$P2_ROWS"
  assert_eq "Phase2 TNO_DEFAULT still absent" "0" "$P2_TNO"
  assert_eq "Phase2 ATR_ID still absent" "0" "$P2_ATR"

  echo ""
  echo "════ PHASE 3: apply HEAD working-tree fix ════"
  liquibase_ora "HEAD fix" "$LB_HEAD"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase3 Liquibase HEAD fix succeeded"
  else
    fail "Phase3 Liquibase HEAD fix failed (exit $LB_RC)"
    print_lb_errors
  fi
  if echo "$LB_OUTPUT" | grep -q "Running Changeset:.*01_schema.oracle.sql::1::sitmun"; then
    fail "Phase3 re-ran sitmun:1 (should only validate)"
  else
    ok "Phase3 did not re-run sitmun:1"
  fi
  if echo "$LB_OUTPUT" | grep -q "19-add-tno-default-oracle"; then
    ok "Phase3 ran 19-add-tno-default-oracle"
  else
    fail "Phase3 did not run 19-add-tno-default-oracle"
  fi
  if echo "$LB_OUTPUT" | grep -q "20_application_tree_order_oracle"; then
    ok "Phase3 ran 20_application_tree_order_oracle"
  else
    fail "Phase3 did not run 20_application_tree_order_oracle"
  fi

  P3_TNO=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_TREE_NOD' AND COLUMN_NAME='TNO_DEFAULT';")
  P3_ATR=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_APP_TREE' AND COLUMN_NAME='ATR_ID';")
  P3_ATR_ORD=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_APP_TREE' AND COLUMN_NAME='ATR_ORDER';")
  P3_ATR_SEQ=$(sqlplus_q "SELECT COUNT(*) FROM STM_SEQUENCE WHERE SEQ_NAME='ATR_ID';")
  P3_ROWS=$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG;")
  assert_eq "Phase3 TNO_DEFAULT present" "1" "$P3_TNO"
  assert_eq "Phase3 ATR_ID present" "1" "$P3_ATR"
  assert_eq "Phase3 ATR_ORDER present" "1" "$P3_ATR_ORD"
  assert_eq "Phase3 ATR_ID sequence present" "1" "$P3_ATR_SEQ"
  assert_ne "Phase3 DATABASECHANGELOG grew" "$P1_ROWS" "$P3_ROWS"

  echo ""
  echo "── Oracle teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

run_oracle_from() {
  local version="$1"
  local tag
  tag=$(stack_tag "$version")
  local CONTAINER=sitmun_upgrade_ora_from
  local NETWORK=sitmun_upgrade_ora_from_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local ORACLE_PWD=password
  local ORACLE_SERVICE
  ORACLE_SERVICE=$(oracle_service_name)
  local TMP
  TMP=$(mktemp -d)
  local LB_SRC LB_HEAD
  LB_SRC=$(extract_tag_liquibase "$tag" oracle "$TMP/src")
  if version_lt "$version" "1.2.7"; then
    quote_csv_embedded_commas "$LB_SRC"
  fi
  # Oracle 23 accepts boolean literals. 11g and the 21c stand-in do not.
  # The rewritten body has a new checksum, so record one HEAD already accepts.
  local ORACLE_BOOL_REWRITES=0
  if [[ "${SITMUN_ORACLE_IMAGE:-}" != *oracle-free* ]]; then
    ORACLE_BOOL_REWRITES=$(python3 "$PREPARE_LB" --oracle-booleans "$LB_SRC")
  fi
  LB_HEAD="$REPO_ROOT/profiles/oracle/liquibase"

  liquibase_ora() {
    local label="$1" changelog_dir="$2"
    # Oracle 11 XE rejects zone regions such as Etc/UTC at session setup (ORA-00604 / ORA-01882).
    local -a liquibase_env=()
    if [[ "${SITMUN_ORACLE_VERSION:-}" == "11" ]]; then
      liquibase_env=(-e "JAVA_TOOL_OPTIONS=-Doracle.jdbc.timezoneAsRegion=false")
    fi
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      ${liquibase_env[@]+"${liquibase_env[@]}"} \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:oracle:thin:@//$CONTAINER:1521/$ORACLE_SERVICE" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      update 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  sqlplus_q() {
    local sql="$1"
    docker exec -i "$CONTAINER" bash 2>/dev/null << DOCKEREOF | tr -d ' \n\r\t'
printf '%s\n' "SET HEADING OFF FEEDBACK OFF PAGESIZE 0 TRIMOUT ON" "${sql}" "EXIT" \
  | sqlplus -s ${DB_USER}/${DB_PASS}@//localhost:1521/${ORACLE_SERVICE} 2>/dev/null
DOCKEREOF
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " Oracle: $tag → HEAD"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker pull "$ORACLE_IMAGE"
  if [[ "${SITMUN_ORACLE_VERSION:-}" == "11" ]]; then
    docker run -d --name "$CONTAINER" --network "$NETWORK" \
      -e ORACLE_PASSWORD="$ORACLE_PWD" \
      -e APP_USER="$DB_USER" \
      -e APP_USER_PASSWORD="$DB_PASS" \
      "$ORACLE_IMAGE"
  else
    docker run -d --name "$CONTAINER" --network "$NETWORK" \
      -e ORACLE_PASSWORD="$ORACLE_PWD" \
      -e APP_USER="$DB_USER" \
      -e APP_USER_PASSWORD="$DB_PASS" \
      -e ORACLE_DATABASE="$DB" \
      "$ORACLE_IMAGE"
  fi

  wait_for_oracle || return 1

  echo ""
  echo "════ PHASE 1: apply $tag ════"
  liquibase_ora "$version" "$LB_SRC"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase $version succeeded"
  else
    fail "Phase1 Liquibase $version failed (exit $LB_RC)"
    print_lb_errors
  fi
  if [[ $LB_RC -eq 0 && "${ORACLE_BOOL_REWRITES:-0}" != "0" ]]; then
    sqlplus_q "UPDATE DATABASECHANGELOG SET MD5SUM='9:99cf8d3a597aeccf7d77f7a7e417469c' WHERE ID='1' AND AUTHOR='sitmun';"
    sqlplus_q "COMMIT;"
  fi
  SRC_MD5=$(sqlplus_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$SRC_MD5"

  echo ""
  echo "════ PHASE 2: apply HEAD ════"
  liquibase_ora "HEAD" "$LB_HEAD"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase2 Liquibase HEAD succeeded"
  else
    fail "Phase2 Liquibase HEAD failed (exit $LB_RC)"
    print_lb_errors
  fi
  if echo "$LB_OUTPUT" | grep -qi "Validation Failed\|checksum"; then
    fail "Phase2 reported checksum validation failure"
  else
    ok "Phase2 no checksum validation failure"
  fi
  if echo "$LB_OUTPUT" | grep -q "Running Changeset:.*01_schema.oracle.sql::1::sitmun"; then
    fail "Phase2 re-ran sitmun:1"
  else
    ok "Phase2 did not re-run sitmun:1"
  fi
  P2_TNO=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_TREE_NOD' AND COLUMN_NAME='TNO_DEFAULT';")
  P2_ATR=$(sqlplus_q "SELECT COUNT(*) FROM USER_TAB_COLUMNS WHERE TABLE_NAME='STM_APP_TREE' AND COLUMN_NAME='ATR_ID';")
  assert_eq "Phase2 TNO_DEFAULT present" "1" "$P2_TNO"
  assert_eq "Phase2 ATR_ID present" "1" "$P2_ATR"

  # Issue #74: the tail of the master, which changelog 26 unblocks on pre-23ai.
  assert_eq "Phase2 changelog 26 applied" "4" \
    "$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG WHERE FILENAME LIKE '%26_map_image_task_type_pre23%';")"
  assert_eq "Phase2 changelog 22 not applied" "0" \
    "$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG WHERE FILENAME LIKE '%22_add_map_image_task_type%';")"
  assert_eq "Phase2 documentExport task type 17" "1" \
    "$(sqlplus_q "SELECT COUNT(*) FROM STM_TSK_TYP WHERE TTY_ID=17 AND TTY_SPEC IS NOT NULL;")"
  assert_eq "Phase2 mapImage task type 18" "1" \
    "$(sqlplus_q "SELECT COUNT(*) FROM STM_TSK_TYP WHERE TTY_ID=18 AND TTY_SPEC IS NOT NULL;")"
  assert_eq "Phase2 documentExport codelists as 1/0 flags" "2" \
    "$(sqlplus_q "SELECT COUNT(*) FROM STM_CODELIST WHERE COD_LIST LIKE 'documentExport.%' AND COD_SYSTEM=1 AND COD_DEFAULT=1;")"
  assert_eq "Phase2 changelog 23 document export tasks" "1" \
    "$(sqlplus_q "SELECT COUNT(*) FROM STM_TASK WHERE TAS_TTASKID=17 AND ROWNUM=1;")"
  assert_eq "Phase2 changelog 24 template regions" "1" \
    "$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG WHERE FILENAME LIKE '%24_add_default_template_regions%' AND ROWNUM=1;")"
  assert_eq "Phase2 changelog 25 auth mode swap" "1" \
    "$(sqlplus_q "SELECT COUNT(*) FROM DATABASECHANGELOG WHERE ID='25-fix-auth-mode-swap';")"

  echo ""
  echo "── Oracle-from teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

run_dev_oracle_from() {
  local version="$1"
  local tag
  tag=$(stack_tag "$version")
  local CONTAINER=sitmun_upgrade_devora_from
  local NETWORK=sitmun_upgrade_devora_from_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local ORACLE_PWD=password
  local TMP
  TMP=$(mktemp -d)
  local LB_SRC LB_HEAD
  LB_SRC=$(extract_tag_liquibase "$tag" development/backend "$TMP/src")
  alias_csv_case "$LB_SRC"
  # No quote_csv_embedded_commas here: the development tree's pre-1.2.7 loadData
  # changesets declare quotchar: ' and hold JSON with commas and newlines, which
  # the rewriter would re-quote with " and Liquibase could no longer parse.
  LB_HEAD="$TMP/head"
  mkdir -p "$LB_HEAD"
  cp -R "$REPO_ROOT/profiles/development/backend/liquibase/." "$LB_HEAD/"
  overlay_shipped_changelog "$LB_HEAD"
  alias_csv_case "$LB_HEAD"

  liquibase_ora() {
    local label="$1" changelog_dir="$2" command="${3:-update}"
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    # context=dev: 04_initial_data_prod maps USE_GENERIC, which
    # 01_schema.oracle.sql never created (04_dev CSV omits that column).
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:oracle:thin:@//$CONTAINER:1521/$DB" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      --contexts=dev \
      "$command" 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  sqlplus_q() {
    local sql="$1"
    docker exec -i "$CONTAINER" bash 2>/dev/null << DOCKEREOF | tr -d ' \n\r\t'
printf '%s\n' "SET HEADING OFF FEEDBACK OFF PAGESIZE 0 TRIMOUT ON" "${sql}" "EXIT" \
  | sqlplus -s ${DB_USER}/${DB_PASS}@//localhost:1521/${DB} 2>/dev/null
DOCKEREOF
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " Development Oracle (context=dev): $tag → HEAD"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker pull "$ORACLE_IMAGE"
  docker run -d --name "$CONTAINER" --network "$NETWORK" \
    -e ORACLE_PASSWORD="$ORACLE_PWD" \
    -e APP_USER="$DB_USER" \
    -e APP_USER_PASSWORD="$DB_PASS" \
    -e ORACLE_DATABASE="$DB" \
    "$ORACLE_IMAGE"

  wait_for_oracle || return 1

  echo ""
  echo "════ PHASE 1: apply $tag ════"
  liquibase_ora "$version" "$LB_SRC"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase $version succeeded"
  else
    fail "Phase1 Liquibase $version failed (exit $LB_RC)"
    print_lb_errors
  fi
  SRC_MD5=$(sqlplus_q "SELECT MD5SUM FROM DATABASECHANGELOG WHERE ID='1' AND AUTHOR='sitmun';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$SRC_MD5"

  echo ""
  echo "════ PHASE 2: apply HEAD ════"
  liquibase_ora "clear checksums" "$LB_HEAD" clearCheckSums
  if [[ $LB_RC -ne 0 ]]; then
    fail "Phase2 clearCheckSums failed (exit $LB_RC)"
    print_lb_errors
  fi
  liquibase_ora "HEAD" "$LB_HEAD"
  if echo "$LB_OUTPUT" | grep -q "upgrade to 1.2.8 first"; then
    ok "Phase2 refused a database that is not 1.2.8"
  else
    fail "Phase2 did not refuse the database (exit $LB_RC)"
    print_lb_errors
  fi

  echo ""
  echo "── Dev-oracle-from teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

# ── Development PostgreSQL from tag ───────────────────────────────────────────

run_dev_postgres_from() {
  local version="$1"
  local tag
  tag=$(stack_tag "$version")
  local CONTAINER=sitmun_upgrade_devpg_from
  local NETWORK=sitmun_upgrade_devpg_from_net
  local DB=sitmun_upgrade
  local DB_USER=sitmun3
  local DB_PASS=sitmun3
  local TMP
  TMP=$(mktemp -d)
  local LB_SRC LB_HEAD
  LB_SRC=$(extract_tag_liquibase "$tag" development/backend "$TMP/src")
  alias_csv_case "$LB_SRC"
  # No quote_csv_embedded_commas here: the development tree's pre-1.2.7 loadData
  # changesets declare quotchar: ' and hold JSON with commas and newlines, which
  # the rewriter would re-quote with " and Liquibase could no longer parse.
  LB_HEAD="$TMP/head"
  mkdir -p "$LB_HEAD"
  cp -R "$REPO_ROOT/profiles/development/backend/liquibase/." "$LB_HEAD/"
  overlay_shipped_changelog "$LB_HEAD"
  alias_csv_case "$LB_HEAD"

  liquibase_pg() {
    local label="$1" changelog_dir="$2" command="${3:-update}"
    echo ""
    echo "── Liquibase: $label ──"
    set +e
    # context=dev: 04_initial_data_prod maps USE_GENERIC, which
    # 01_schema.postgresql.sql never created (04_dev CSV omits that column).
    LB_OUTPUT=$(docker run --rm \
      --network "$NETWORK" \
      -v "$changelog_dir:/liquibase/changelog:ro" \
      liquibase/liquibase:4.29 \
      --url="jdbc:postgresql://$CONTAINER:5432/$DB" \
      --username="$DB_USER" \
      --password="$DB_PASS" \
      --changeLogFile="changelog/master.xml" \
      --contexts=dev \
      "$command" 2>&1)
    LB_RC=$?
    set -e
    print_lb_snippet
  }

  psql_q() {
    docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DB" -t -A -c "$1" 2>/dev/null | tr -d ' \n'
  }

  echo ""
  echo "════════════════════════════════════════════════════"
  echo " Development PostgreSQL (context=dev): $tag → HEAD"
  echo "════════════════════════════════════════════════════"

  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  docker network create "$NETWORK"
  docker run -d --name "$CONTAINER" --network "$NETWORK" \
    -e POSTGRES_DB="$DB" \
    -e POSTGRES_USER="$DB_USER" \
    -e POSTGRES_PASSWORD="$DB_PASS" \
    "$POSTGRES_IMAGE"

  echo -n "  Waiting for Postgres"
  for _ in $(seq 1 40); do
    if docker exec "$CONTAINER" pg_isready -U "$DB_USER" -d "$DB" -q 2>/dev/null; then
      echo " ready."
      break
    fi
    sleep 1
    echo -n "."
  done

  echo ""
  echo "════ PHASE 1: apply $tag ════"
  liquibase_pg "$version" "$LB_SRC"
  if [[ $LB_RC -eq 0 ]]; then
    ok "Phase1 Liquibase $version succeeded"
  else
    fail "Phase1 Liquibase $version failed (exit $LB_RC)"
    print_lb_errors
  fi
  SRC_MD5=$(psql_q "SELECT md5sum FROM databasechangelog WHERE id='1' AND author='sitmun';")
  assert_ne "Phase1 sitmun:1 MD5SUM set" "" "$SRC_MD5"

  echo ""
  echo "════ PHASE 2: apply HEAD ════"
  liquibase_pg "clear checksums" "$LB_HEAD" clearCheckSums
  if [[ $LB_RC -ne 0 ]]; then
    fail "Phase2 clearCheckSums failed (exit $LB_RC)"
    print_lb_errors
  fi
  liquibase_pg "HEAD" "$LB_HEAD"
  if echo "$LB_OUTPUT" | grep -q "upgrade to 1.2.8 first"; then
    ok "Phase2 refused a database that is not 1.2.8"
  else
    fail "Phase2 did not refuse the database (exit $LB_RC)"
    print_lb_errors
  fi

  echo ""
  echo "── Dev-postgres-from teardown ──"
  docker rm -f "$CONTAINER" 2>/dev/null || true
  docker network rm "$NETWORK" 2>/dev/null || true
  rm -rf "$TMP"
}

# ── main ──────────────────────────────────────────────────────────────────────

echo "════════════════════════════════════════════════════"
echo " SITMUN Liquibase upgrade"
echo "════════════════════════════════════════════════════"

case "$TARGET" in
  postgres) run_postgres ;;
  oracle)   run_oracle ;;
  both)
    run_postgres
    run_oracle
    ;;
  postgres-from)
    run_postgres_from "${2:?usage: $0 postgres-from <X.Y.Z>}"
    ;;
  oracle-from)
    run_oracle_from "${2:?usage: $0 oracle-from <X.Y.Z>}"
    ;;
  dev-postgres-from)
    run_dev_postgres_from "${2:?usage: $0 dev-postgres-from <X.Y.Z>}"
    ;;
  dev-oracle-from)
    run_dev_oracle_from "${2:?usage: $0 dev-oracle-from <X.Y.Z>}"
    ;;
  all)
    run_postgres
    run_postgres_from 1.2.8
    run_oracle
    run_oracle_from 1.2.6
    run_oracle_from 1.2.7
    run_oracle_from 1.2.8
    run_dev_postgres_from 1.2.6
    run_dev_oracle_from 1.2.6
    ;;
  matrix)
    for v in 1.2.3 1.2.4 1.2.5 1.2.6 1.2.7 1.2.8; do
      run_postgres_from "$v"
      run_oracle_from "$v"
      run_dev_postgres_from "$v"
      run_dev_oracle_from "$v"
    done
    ;;
  *)
    echo "Usage: $0 [postgres|oracle|both|postgres-from <ver>|oracle-from <ver>|dev-postgres-from <ver>|dev-oracle-from <ver>|all|matrix]"
    exit 2
    ;;
esac

echo ""
echo "════════════════════════════════════════════════════"
printf " Results: %d passed, %d failed\n" "$PASS" "$FAIL"
echo "════════════════════════════════════════════════════"
[[ $FAIL -eq 0 ]] && exit 0 || exit 1
