# Sourced by compare-schema-drift.sh. Builds a fresh 1.3.0 database and a
# 1.2.9 database upgraded with the shipped master, then diffs them.

# shellcheck source=SCRIPTDIR/backend-liquibase.sh
source "$(dirname "${BASH_SOURCE[0]}")/backend-liquibase.sh"

run_fresh_vs_upgraded() {
  local engine="$1"
  local source_tag="${2:-1.2.9}"
  local image port kind profile service
  local use_colima=0
  case "$engine" in
    postgres-16) image=postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d; port=54375; kind=postgres; profile=postgres ;;
    postgres-12) image=postgres:12-alpine@sha256:7c8f4870583184ebadf7f17a6513620aac5f365a7938dc6a6911c1d5df2f481a; port=54376; kind=postgres; profile=postgres ;;
    oracle-23) image=gvenzl/oracle-free:23-slim@sha256:48a3d9db7fa7c2a2fdbdf5fff7502c93e807349a2d625718fe61668cc3daa844; port=15240; kind=oracle; profile=oracle; service=sitmun3 ;;
    oracle-21) image=gvenzl/oracle-xe:21-slim@sha256:ecdf4302ac3d134e1bac5ef6e0c223c2d0f4d4d2b6d551aa79b2346f1ab8f792; port=15241; kind=oracle; profile=oracle; service=sitmun3; use_colima=1 ;;
    oracle-11) image=gvenzl/oracle-xe:11@sha256:d473674de2145270fcf6749aba6145898880f7ff09025584fcc37704e130b5b8; port=15242; kind=oracle11; profile=oracle; service=XE; use_colima=1 ;;
    *) echo "unknown engine $engine" >&2; return 2 ;;
  esac

  local container="sitmun-fvu-${engine}"
  local out="${OUT_ROOT}/fresh-vs-upgraded/${engine}"
  local src="$REPO_ROOT/build/fvu-${engine}"
  local tag="legacy/sitmun-application-stack/sitmun-application-stack/${source_tag}"
  local shipped="$REPO_ROOT/sitmun-backend/src/main/resources/db/changelog"
  rm -rf "$out" "$src"
  mkdir -p "$out" "$src"
  git -C "$REPO_ROOT" archive "$tag" "profiles/${profile}/liquibase" | tar -x -C "$src"
  local changelog="$src/profiles/${profile}/liquibase"

  # On macOS only the database runs in Colima; `command docker` below is this
  # machine's Docker, which runs Liquibase against the published port.
  if [[ "$use_colima" == "1" && "$(uname -s)" == "Darwin" ]]; then
    docker() { colima ssh --profile oracle-xe -- sudo docker "$@"; }
  fi

  docker rm -f "$container" >/dev/null 2>&1 || true
  if [[ "$kind" == "postgres" ]]; then
    docker run -d --name "$container" -p "${port}:5432" \
      -e POSTGRES_USER=sitmun3 -e POSTGRES_PASSWORD=sitmun3 -e POSTGRES_DB=sitmun3 \
      "$image" >/dev/null || return 2
    local _
    for _ in $(seq 1 60); do
      docker exec "$container" pg_isready -U sitmun3 -d sitmun3 -q && break
      sleep 1
    done
  else
    local -a env=(-e ORACLE_PASSWORD=password -e APP_USER=sitmun3 -e APP_USER_PASSWORD=sitmun3)
    if [[ "$kind" != "oracle11" ]]; then
      env+=(-e ORACLE_DATABASE=sitmun3)
    fi
    docker run -d --name "$container" -p "${port}:1521" \
      "${env[@]}" "$image" >/dev/null || return 2
    echo "waiting for $engine"
    local ready=0
    for _ in $(seq 1 180); do
      if docker logs "$container" 2>&1 | grep -q "DATABASE IS READY TO USE"; then
        ready=1
        break
      fi
      sleep 10
    done
    [[ "$ready" == "1" ]] || { echo "$engine did not become ready" >&2; return 1; }
  fi

  # The shipped changelog runs Java custom changes, which the Liquibase image cannot load: it is
  # applied with the backend's own Liquibase and classes, as the backend applies it at start.
  local jar="${SITMUN_BACKEND_JAR:-}"
  if [[ -z "$jar" ]]; then
    (cd "$REPO_ROOT" && ./gradlew --no-daemon -q :sitmun-backend:bootJar) || { echo "bootJar failed" >&2; return 1; }
    jar=$(ls -t "$REPO_ROOT"/sitmun-backend/build/libs/*.jar | grep -v -- '-plain\.jar$' | head -1)
  fi
  local classpath
  classpath=$(backend_classpath "$jar" "$src/backend") || return 1

  backend_update() {
    local url
    if [[ "$kind" == "postgres" ]]; then
      url="jdbc:postgresql://localhost:${port}/sitmun3"
    else
      url="jdbc:oracle:thin:@//localhost:${port}/${service}"
    fi
    local tool_options=""
    [[ "$kind" == "oracle11" ]] && tool_options=-Doracle.jdbc.timezoneAsRegion=false
    JAVA_TOOL_OPTIONS="$tool_options" backend_liquibase "$classpath" update "$url" sitmun3 sitmun3 \
      "$shipped" db.changelog-master.yaml upgrade.defaultLanguage=en
  }

  liquibase_on() {
    local dir="$1" file="$2"
    local -a cmd=(command docker run --rm --add-host=host.docker.internal:host-gateway)
    if [[ "$kind" == "oracle11" ]]; then
      cmd+=(-e "JAVA_TOOL_OPTIONS=-Doracle.jdbc.timezoneAsRegion=false")
    fi
    local url
    if [[ "$kind" == "postgres" ]]; then
      url="jdbc:postgresql://host.docker.internal:${port}/sitmun3"
    else
      url="jdbc:oracle:thin:@//host.docker.internal:${port}/${service}"
    fi
    "${cmd[@]}" -v "$dir:/liquibase/changelog:ro" liquibase/liquibase:4.29 \
      --search-path=/liquibase/changelog \
      --url="$url" --username=sitmun3 --password=sitmun3 \
      --changeLogFile="$file" update \
      -D=upgrade.defaultLanguage=en
  }

  reset_user_tables() {
    if [[ "$kind" == "postgres" ]]; then
      docker exec "$container" psql -U sitmun3 -d sitmun3 -v ON_ERROR_STOP=1 -c \
        "DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO sitmun3;" >/dev/null
      return
    fi
    local connect="sitmun3/sitmun3@//localhost:1521/${service}"
    cat > "$out/reset.sql" <<'SQL'
BEGIN
  FOR t IN (SELECT table_name FROM user_tables) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE "' || t.table_name || '" CASCADE CONSTRAINTS PURGE';
  END LOOP;
  FOR s IN (SELECT sequence_name FROM user_sequences) LOOP
    EXECUTE IMMEDIATE 'DROP SEQUENCE "' || s.sequence_name || '"';
  END LOOP;
END;
/
PURGE RECYCLEBIN;
EXIT
SQL
    docker exec -i "$container" sqlplus -s "$connect" < "$out/reset.sql" >/dev/null
  }

  dump_side() {
    local side="$1"
    local prefix="$out/$side"
    if [[ "$kind" == "postgres" ]]; then
      dump_pg_schema "$container" sitmun3 sitmun3 "$prefix"
      docker exec "$container" psql -U sitmun3 -d sitmun3 -v ON_ERROR_STOP=1 -At -F '|' -c \
        "SELECT cod_list, cod_value, CASE WHEN cod_default THEN 'true' ELSE 'false' END FROM stm_codelist WHERE cod_system ORDER BY 1, 2" \
        > "${prefix}.codelists"
      docker exec "$container" psql -U sitmun3 -d sitmun3 -v ON_ERROR_STOP=1 -At -c \
        "SELECT COUNT(*) FROM stm_translation t WHERE t.tra_column = 'CodeListValue.description' AND NOT EXISTS (SELECT 1 FROM stm_codelist c WHERE c.cod_id = t.tra_eleid)" \
        > "${prefix}.integrity"
      docker exec "$container" psql -U sitmun3 -d sitmun3 -v ON_ERROR_STOP=1 -At -F '|' -c \
        "SELECT cnf_name, cnf_value FROM stm_conf ORDER BY 1" \
        > "${prefix}.configuration"
    else
      dump_oracle_schema "$container" sitmun3 sitmun3 "$service" "$prefix"
      local connect="sitmun3/sitmun3@//localhost:1521/${service}"
      docker exec "$container" bash -c "echo \"
SET PAGESIZE 0 FEEDBACK OFF HEADING OFF LINESIZE 400 TRIMSPOOL ON
SELECT cod_list||'|'||cod_value||'|'||CASE cod_default WHEN 1 THEN 'true' ELSE 'false' END
FROM stm_codelist WHERE cod_system = 1 ORDER BY cod_list, cod_value;
EXIT
\" | sqlplus -s ${connect}" | sed '/^$/d' > "${prefix}.codelists"
      docker exec "$container" bash -c "echo \"
SET PAGESIZE 0 FEEDBACK OFF HEADING OFF LINESIZE 40 TRIMSPOOL ON
SELECT COUNT(*) FROM stm_translation t WHERE t.tra_column = 'CodeListValue.description' AND NOT EXISTS (SELECT 1 FROM stm_codelist c WHERE c.cod_id = t.tra_eleid);
EXIT
\" | sqlplus -s ${connect}" | tr -d '[:space:]' > "${prefix}.integrity"
      echo >> "${prefix}.integrity"
      docker exec "$container" bash -c "echo \"
SET PAGESIZE 0 FEEDBACK OFF HEADING OFF LINESIZE 400 TRIMSPOOL ON
SELECT cnf_name||'|'||cnf_value FROM stm_conf ORDER BY cnf_name;
EXIT
\" | sqlplus -s ${connect}" | sed '/^$/d' > "${prefix}.configuration"
    fi
  }

  # A failed update stops here: two sides that stopped at the same changeset still compare equal.
  migration_failed() {
    echo "$engine: $1 failed" >&2
    unset -f docker 2>/dev/null || true
    return 1
  }

  echo "── $engine fresh 1.3.0 ──"
  backend_update || { migration_failed "fresh update"; return 1; }
  dump_side fresh

  echo "── $engine 1.2.9 upgraded ──"
  reset_user_tables
  liquibase_on "$changelog" master.xml || { migration_failed "${source_tag} changelog"; return 1; }
  backend_update || { migration_failed "upgrade"; return 1; }
  dump_side upgraded

  local rc=0
  python3 "$REPO_ROOT/tools/bin/compare_fresh_vs_upgraded.py" "$out" || rc=$?
  if [[ "$rc" != "0" ]]; then
    unset -f docker 2>/dev/null || true
    return "$rc"
  fi

  if [[ "${FVU_PROVE_RED:-}" == "1" ]]; then
    echo "── $engine deliberate gap ──"
    if [[ "$kind" == "postgres" ]]; then
      docker exec "$container" psql -U sitmun3 -d sitmun3 -v ON_ERROR_STOP=1 -c \
        "DELETE FROM stm_codelist WHERE cod_list = 'application.type' AND cod_value = 'I'" >/dev/null
    else
      local connect="sitmun3/sitmun3@//localhost:1521/${service}"
      docker exec "$container" bash -c "echo \"
DELETE FROM stm_codelist WHERE cod_list = 'application.type' AND cod_value = 'I';
COMMIT;
EXIT
\" | sqlplus -s ${connect}" >/dev/null
    fi
    dump_side upgraded
    if python3 "$REPO_ROOT/tools/bin/compare_fresh_vs_upgraded.py" "$out"; then
      echo "gate stayed green after deleting application.type/I" >&2
      unset -f docker 2>/dev/null || true
      return 1
    fi
    echo "gate went red after deleting application.type/I"
  fi

  docker rm -f "$container" >/dev/null 2>&1 || true
  unset -f docker 2>/dev/null || true
  return 0
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  engine="${1:?usage: $0 postgres-16|postgres-12|oracle-23|oracle-21|oracle-11 [source-tag]}"
  source_tag="${2:-1.2.9}"
  exec bash "$(cd "$(dirname "$0")" && pwd)/compare-schema-drift.sh" fresh-vs-upgraded "$engine" "$source_tag"
fi
