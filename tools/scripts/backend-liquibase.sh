# shellcheck shell=bash
# Sourced. Runs Liquibase from a backend jar built from this checkout: its Liquibase, its JDBC
# drivers and its Java custom changes, which the liquibase/liquibase image lacks.

# backend_classpath <jar> <dir>: unpacks the jar's classes and libraries into <dir>; prints the classpath.
backend_classpath() {
  unzip -q -o "$1" 'BOOT-INF/classes/*' 'BOOT-INF/lib/*' -d "$2" || return 1
  echo "$2/BOOT-INF/classes:$2/BOOT-INF/lib/*"
}

# backend_liquibase <classpath> update|validate <url> <user> <password> <changelog dir> <file> [name=value...]
# Java options such as Oracle 11g's -Doracle.jdbc.timezoneAsRegion=false go in JAVA_TOOL_OPTIONS.
backend_liquibase() {
  local classpath="$1"
  shift
  java -Duser.timezone=Etc/UTC -cp "$classpath" "$(dirname "${BASH_SOURCE[0]}")/BackendLiquibase.java" "$@"
}
