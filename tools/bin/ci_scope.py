#!/usr/bin/env python3
"""Choose the database tier for a change, and whether one install runs.

Prints GitHub Actions outputs: tier=none|backend|persistence and db=true|false.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

# Liquibase changelogs, and the database test harness itself.
PERSISTENCE_PREFIXES = (
    "sitmun-backend/src/main/resources/db/changelog/",
    "sitmun-backend/src/test/resources/db/changelog-test/",
    ".github/actions/backend-database/",
)

PERSISTENCE_FILES = {"tools/tests/test_backend_db_boot.sh", ".github/workflows/required-codelists.yml"}

MAIN_JAVA = "sitmun-backend/src/main/java/"

# Entities and repositories decide the SQL Hibernate sends, so they select the database tier too.
ENTITY_OR_REPOSITORY = re.compile(
    r"@(Entity|Embeddable|MappedSuperclass|Converter|Query)\b|\b(interface|class)\s+\w*Repository\b"
)

CATALOG = "gradle/libs.versions.toml"

# Hibernate, Liquibase and the PostgreSQL driver take their versions from the Spring Boot BOM.
DATABASE_CATALOG_LINE = re.compile(
    r"^[+-]\s*(spring-boot|oracle-jdbc|querydsl)\s*="
    r"|^[+-].*(hibernate|postgresql|ojdbc|liquibase|querydsl|h2database|mssql|jdbc|data-jpa)",
    re.MULTILINE,
)

INSTALLS = ("postgres-12", "postgres-16", "oracle-11", "oracle-19")

GRADLE_PATHS = (
    "gradle/**",
    "build.gradle",
    "settings.gradle",
    "gradle.properties",
    "gradlew",
    ".java-version",
)

SETUP_GRADLE = ".github/actions/setup-gradle/**"

JAVA_BUILD = (*GRADLE_PATHS, SETUP_GRADLE)

E2E_SHARED = (
    "e2e/fixtures/**",
    "e2e/ports.mjs",
    "package.json",
    "pnpm-lock.yaml",
    ".nvmrc",
    ".java-version",
    ".github/workflows/e2e.yml",
    *JAVA_BUILD,
)

FILTERS = {
    # Each job's own workflow file selects it, so an edit to the file runs the job it changes.
    "admin": ("sitmun-admin/**", ".nvmrc", "pnpm-lock.yaml", ".github/workflows/ci-admin.yml"),
    "viewer": ("sitmun-viewer/**", ".nvmrc", "pnpm-lock.yaml", ".github/workflows/ci-viewer.yml"),
    "mobile": ("sitmun-mobile/**", ".nvmrc", "pnpm-lock.yaml", ".github/workflows/ci-mobile.yml"),
    "backend": ("sitmun-backend/**", ".github/workflows/ci-backend.yml", *JAVA_BUILD),
    "proxy": ("sitmun-proxy/**", ".github/workflows/ci-proxy.yml", *JAVA_BUILD),
    "mbtiles": ("sitmun-addons/sitmun-mbtiles/**", ".github/workflows/ci-mbtiles.yml", *JAVA_BUILD),
    "shared": ("sitmun-common/**", ".github/workflows/ci-shared.yml", *JAVA_BUILD),
    "docker": (
        "docker/**",
        "compose.yaml",
        "compose.dev-ports.yaml",
        ".dockerignore",
        "sitmun-admin/**",
        "sitmun-viewer/**",
        "sitmun-backend/**",
        "sitmun-proxy/**",
        "sitmun-common/**",
        "sitmun-addons/**",
        ".github/workflows/ci-docker.yml",
        SETUP_GRADLE,
    ),
    # The dictionary checks read the schema files, the entities and OpenAPI, and the admin and viewer forms.
    "dictionary": (
        "sitmun-backend/**",
        "sitmun-admin/src/**",
        "sitmun-viewer/src/**",
        "tools/dictionary/**",
        "tools/bin/check_data_dictionary.py",
        "tools/bin/check_data_dictionary_clients.mjs",
        "tools/bin/data_dictionary_lib.py",
        "tools/bin/seed_data_dictionary.py",
        "tools/bin/testdata/data_dictionary/**",
        SETUP_GRADLE,
    ),
    "e2e_admin": (
        "sitmun-admin/**",
        "sitmun-backend/**",
        "sitmun-common/**",
        "e2e/admin/**",
        "e2e/scripts/e2e-admin.mjs",
        "e2e/scripts/e2e-backend.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.config.ts",
        "e2e/scripts/e2e-wms-stub.mjs",
        "e2e/scripts/e2e-ign-wfs.mjs",
        "e2e/scripts/e2e-wmts-stub.mjs",
        *E2E_SHARED,
    ),
    "e2e_viewer": (
        "sitmun-viewer/**",
        "sitmun-backend/**",
        "sitmun-proxy/**",
        "sitmun-common/**",
        "e2e/viewer/**",
        "e2e/scripts/e2e-viewer.mjs",
        "e2e/scripts/e2e-backend.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-proxy.mjs",
        "e2e/scripts/e2e-wms-stub.mjs",
        "e2e/scripts/e2e-ign-wfs.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.viewer.config.ts",
        "e2e/scripts/e2e-wmts-stub.mjs",
        *E2E_SHARED,
    ),
    "e2e_contact": (
        "sitmun-admin/**",
        "sitmun-viewer/**",
        "sitmun-backend/**",
        "sitmun-common/**",
        "e2e/application-contact/**",
        "e2e/scripts/e2e-admin.mjs",
        "e2e/scripts/e2e-viewer.mjs",
        "e2e/scripts/e2e-backend.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.application-contact.config.ts",
        *E2E_SHARED,
    ),
    "e2e_mia": (
        "sitmun-admin/**",
        "sitmun-viewer/**",
        "sitmun-backend/**",
        "sitmun-proxy/**",
        "sitmun-common/**",
        "e2e/mia-cross/**",
        "e2e/scripts/e2e-admin.mjs",
        "e2e/scripts/e2e-viewer.mjs",
        "e2e/scripts/e2e-backend.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-proxy.mjs",
        "e2e/scripts/e2e-wms-stub.mjs",
        "e2e/scripts/e2e-ign-wfs.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.mia-cross.config.ts",
        *E2E_SHARED,
    ),
    "e2e_mobile_web": (
        "sitmun-mobile/**",
        "sitmun-backend/**",
        "sitmun-proxy/**",
        "sitmun-addons/**",
        "sitmun-common/**",
        "e2e/mobile/**",
        "e2e/scripts/e2e-backend-mobile.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-proxy-mobile.mjs",
        "e2e/scripts/e2e-mbtiles.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.mobile.config.ts",
        "e2e/scripts/e2e-mobile-gateway.mjs",
        "e2e/scripts/e2e-wmts-stub.mjs",
        *E2E_SHARED,
    ),
    "e2e_mobile_android": (
        "sitmun-mobile/**",
        "sitmun-backend/**",
        "sitmun-proxy/**",
        "sitmun-addons/**",
        "sitmun-common/**",
        "e2e/mobile/**",
        "e2e/scripts/e2e-mobile-android.mjs",
        "e2e/scripts/android-backup-check.mjs",
        "e2e/scripts/e2e-mobile-gateway.mjs",
        "e2e/scripts/e2e-backend-mobile.mjs",
        "e2e/scripts/e2e-h2-changelog.mjs",
        "e2e/scripts/e2e-proxy-mobile.mjs",
        "e2e/scripts/e2e-mbtiles.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.mobile.config.ts",
        "e2e/scripts/e2e-wms-stub.mjs",
        "e2e/scripts/e2e-ign-wfs.mjs",
        "e2e/scripts/e2e-wmts-stub.mjs",
        *E2E_SHARED,
    ),
}


# CodeQL extracts every source file a Java build compiles, so a module's entry lists the
# sitmun-common modules it depends on.
CODEQL = {
    "backend": ("java", ":sitmun-backend:assemble", ("sitmun-backend/**", "sitmun-common/**", *JAVA_BUILD)),
    "proxy": (
        "java",
        ":sitmun-proxy:assemble",
        ("sitmun-proxy/**", "sitmun-common/sitmun-proxy-contract/**", *JAVA_BUILD),
    ),
    "mbtiles": ("java", ":sitmun-mbtiles:assemble", ("sitmun-addons/sitmun-mbtiles/**", *JAVA_BUILD)),
    "common": (
        "java",
        ":sitmun-spring-upstream:assemble :sitmun-proxy-contract:assemble",
        ("sitmun-common/**", *JAVA_BUILD),
    ),
    "admin": ("javascript", "", ("sitmun-admin/**",)),
    "viewer": ("javascript", "", ("sitmun-viewer/**",)),
    "edition": ("javascript", "", ("sitmun-mobile/sitmun-edition/**",)),
    "touristic": ("javascript", "", ("sitmun-mobile/sitmun-touristic/**",)),
}

CODEQL_ALL = (".github/workflows/codeql.yml",)


def codeql_matrix(paths: list[str] | None) -> list[dict[str, str]]:
    """Matrix entries for the CodeQL components the paths touch; None selects every component."""

    def touched(patterns: tuple[str, ...]) -> bool:
        if paths is None:
            return True
        return any(matches(path, pattern) for path in paths for pattern in (*patterns, *CODEQL_ALL))

    return [
        {"component": component, "language": language, "gradle_tasks": tasks}
        for component, (language, tasks, patterns) in CODEQL.items()
        if touched(patterns)
    ]


def persistence_path(path: str) -> bool:
    if path in PERSISTENCE_FILES:
        return True
    if path.startswith(".github/workflows/test-") and path.endswith(".yml"):
        return True
    if path.startswith("profiles/") and "/liquibase/" in path:
        return True
    return any(path.startswith(prefix) for prefix in PERSISTENCE_PREFIXES)


def entity_or_repository(path: str, text: str | None) -> bool:
    return bool(text) and path.startswith(MAIN_JAVA) and path.endswith(".java") and bool(
        ENTITY_OR_REPOSITORY.search(text)
    )


def database_catalog_change(path: str, text: str | None) -> bool:
    return path == CATALOG and bool(text) and bool(DATABASE_CATALOG_LINE.search(text))


def tier(changes: list[tuple[str, str | None]]) -> str:
    """Text is a backend main Java file's content, or the catalog's changed lines."""
    result = "none"
    for path, text in changes:
        if persistence_path(path) or entity_or_repository(path, text) or database_catalog_change(path, text):
            return "persistence"
        if path.startswith("sitmun-backend/"):
            result = "backend"
    return result


def release_pull_request(event: str, base_ref: str) -> bool:
    """A pull request into main is a release: it runs every job, whatever it changes."""
    return event == "pull_request" and base_ref == "main"


def runs(tier_name: str, install: str, base_ref: str, event: str) -> bool:
    if event == "workflow_dispatch" or base_ref == "main":
        return True
    return tier_name == "persistence"


def _show(repo: Path, rev: str, path: str) -> str | None:
    try:
        return subprocess.check_output(
            ["git", "show", f"{rev}:{path}"], cwd=repo, text=True, stderr=subprocess.DEVNULL
        )
    except subprocess.CalledProcessError:
        return None


def _changed_lines(repo: Path, base: str, head: str, path: str) -> str:
    out = subprocess.check_output(
        ["git", "diff", "--unified=0", f"{base}...{head}", "--", path], cwd=repo, text=True
    )
    return "\n".join(
        line for line in out.splitlines() if line[:1] in "+-" and not line.startswith(("+++", "---"))
    )


def changes_between(repo: Path, base: str, head: str) -> list[tuple[str, str | None]]:
    """List changed paths with the text of each backend main Java file.

    --no-renames lists both sides of a move, so moving a changelog or an entity away still counts.
    A deleted file is read from the base commit, any other from the head.
    For the version catalog, the text is its added and removed lines.
    """
    out = subprocess.check_output(
        ["git", "diff", "--name-status", "--no-renames", f"{base}...{head}"],
        cwd=repo,
        text=True,
    )
    changes: list[tuple[str, str | None]] = []
    for line in out.splitlines():
        if not line.strip():
            continue
        status, path = line.split("\t", 1)
        text = None
        if path.startswith(MAIN_JAVA) and path.endswith(".java"):
            text = _show(repo, base if status.startswith("D") else head, path)
        elif path == CATALOG:
            text = _changed_lines(repo, base, head, path)
        changes.append((path, text))
    return changes


def changes_tier(repo: Path, base: str, head: str) -> str:
    return tier(changes_between(repo, base, head))


def matches(path: str, pattern: str) -> bool:
    if pattern.endswith("/**"):
        root = pattern[:-3]
        return path == root or path.startswith(root + "/")
    return path == pattern


# Sources that no running server, built app or image contains: Java tests (the suites start bootRun
# and the images build with -x check) and app unit specs. Test resources are not here: the suites
# boot H2 from the backend's test changelog.
TEST_SOURCE = re.compile(
    r"^sitmun-(backend|proxy|common/[^/]+|addons/[^/]+)/src/test/java/"
    r"|^sitmun-(admin|viewer|mobile/[^/]+)/src/.*\.spec\.ts$"
)

# A component's notes, which no suite reads.
NOTES = re.compile(r"^sitmun-(admin|viewer|backend|proxy|mobile/[^/]+|common/[^/]+|addons/[^/]+)/(CHANGELOG|README)\.md$")


def selects(name: str, path: str, patterns: tuple[str, ...]) -> bool:
    """Whether a changed path selects a job; the E2E suites and the image build ignore what they never load."""
    suite = name.startswith("e2e_")
    if (suite or name == "docker") and TEST_SOURCE.search(path) or suite and NOTES.search(path):
        return False
    return any(matches(path, pattern) for pattern in patterns)


# Server-side inputs of the Android suite. On a pull request they don't select it: Mobile Web runs
# against the same servers there. The push to dev runs it (see main(), --passed).
ANDROID_SERVER_SIDE = (
    "sitmun-backend/**",
    "sitmun-proxy/**",
    "sitmun-addons/**",
    "sitmun-common/**",
    "e2e/scripts/e2e-mbtiles.mjs",
    "e2e/scripts/e2e-process.mjs",
    *(path for path in GRADLE_PATHS if path != ".java-version"),
)

PULL_REQUEST_FILTERS = {
    **FILTERS,
    "e2e_mobile_android": tuple(p for p in FILTERS["e2e_mobile_android"] if p not in ANDROID_SERVER_SIDE),
}


LOCKFILE = "pnpm-lock.yaml"

# Lockfile importers each app job or E2E suite installs. A lockfile change selects it only when the
# packages reachable from these importers change. The app jobs install their own app, not the root.
LOCK_IMPORTERS = {
    "admin": ("sitmun-admin",),
    "viewer": ("sitmun-viewer",),
    "mobile": ("sitmun-mobile/sitmun-edition", "sitmun-mobile/sitmun-touristic"),
    "e2e_admin": (".", "sitmun-admin"),
    "e2e_viewer": (".", "sitmun-viewer"),
    "e2e_mobile_web": (".", "sitmun-mobile/sitmun-edition", "sitmun-mobile/sitmun-touristic"),
    "e2e_mobile_android": (".", "sitmun-mobile/sitmun-edition", "sitmun-mobile/sitmun-touristic"),
}

# Gradle projects each E2E suite runs. A catalog change selects the suite only when one of these
# build files uses an entry the change touches. The root build.gradle is left out: it only applies
# Spotless, which no E2E suite runs.
GRADLE_PROJECTS = {
    "e2e_admin": (
        "sitmun-backend",
        "sitmun-common/sitmun-proxy-contract",
        "sitmun-common/sitmun-spring-upstream",
    ),
    "e2e_viewer": (
        "sitmun-backend",
        "sitmun-proxy",
        "sitmun-common/sitmun-proxy-contract",
        "sitmun-common/sitmun-spring-upstream",
    ),
    "e2e_mobile_web": (
        "sitmun-backend",
        "sitmun-proxy",
        "sitmun-addons/sitmun-mbtiles",
        "sitmun-common/sitmun-proxy-contract",
        "sitmun-common/sitmun-spring-upstream",
    ),
    "e2e_mobile_android": (
        "sitmun-backend",
        "sitmun-proxy",
        "sitmun-addons/sitmun-mbtiles",
        "sitmun-common/sitmun-proxy-contract",
        "sitmun-common/sitmun-spring-upstream",
    ),
}

# Catalog entries that only format code. No E2E suite runs Spotless.
FORMATTER_ACCESSORS = {"libs.plugins.spotless", "libs.versions.spotless", "libs.versions.google.java.format"}

CATALOG_ENTRY = re.compile(r"^[+-]\s*([A-Za-z0-9_.-]+)\s*=\s*(.+?)\s*$")
VERSION_REF = re.compile(r'version\.ref\s*=\s*"([^"]+)"')


def _lock_key(name: str, version: str) -> str:
    # An alias resolves to another package: `shim: string-width@4.2.3`.
    return version if "@" in version.split("(", 1)[0] else f"{name}@{version}"


def lock_closure(text: str, importers: tuple[str, ...]) -> set[str]:
    """Return the packages a pnpm v9 lockfile installs for the given importers, transitively."""
    seeds: list[str] = []
    graph: dict[str, list[str]] = {}
    section = importer = package = node = None
    for line in text.splitlines():
        if not line.strip() or line == "---":
            continue
        indent = len(line) - len(line.lstrip())
        key, _, value = line.strip().partition(":")
        key, value = key.strip("'"), value.strip().strip("'")
        if indent == 0:
            section = key
        elif section == "importers":
            if indent == 2:
                importer = key
            elif indent == 6:
                package = key
            elif indent == 8 and key == "version" and importer in importers:
                seeds.append(_lock_key(package, value))
        elif section == "snapshots":
            if indent == 2:
                node = line.strip().rstrip("{}").rstrip().removesuffix(":").strip("'")
                graph.setdefault(node, [])
            elif indent == 4:
                package = key
            elif indent == 6 and package in ("dependencies", "optionalDependencies"):
                graph[node].append(_lock_key(key, value))
    reached: set[str] = set()
    while seeds:
        current = seeds.pop()
        if current not in reached:
            reached.add(current)
            seeds.extend(graph.get(current, []))
    return reached


def _lock_unchanged_for(repo: Path, base: str, head: str, importers: tuple[str, ...]) -> bool:
    def closure(rev: str) -> set[str] | None:
        shown = subprocess.run(["git", "show", f"{rev}:{LOCKFILE}"], cwd=repo, capture_output=True, text=True)
        return lock_closure(shown.stdout, importers) if shown.returncode == 0 else None

    before = closure(base)
    return before is not None and before == closure(head)


def _accessor(prefix: str, alias: str) -> str:
    return prefix + re.sub(r"[-_.]", ".", alias)


def catalog_accessors(changed: str, catalog: str) -> set[str] | None:
    """Return the `libs.` accessors that changed catalog lines touch, or None for a line it cannot read."""
    refs: dict[str, set[str]] = {}
    for line in catalog.splitlines():
        entry, ref = CATALOG_ENTRY.match("+" + line.strip()), VERSION_REF.search(line)
        if entry and ref:
            prefix = "libs.plugins." if re.search(r"\bid\s*=", line) else "libs."
            refs.setdefault(ref.group(1), set()).add(_accessor(prefix, entry.group(1)))
    found: set[str] = set()
    for line in changed.splitlines():
        entry = CATALOG_ENTRY.match(line)
        if not entry:
            return None
        alias, value = entry.groups()
        if value.startswith("{"):
            found.add(_accessor("libs.plugins." if re.search(r"\bid\s*=", value) else "libs.", alias))
        elif value.startswith("["):
            found.add(_accessor("libs.bundles.", alias))
        elif value.startswith('"') and ":" in value:
            found.add(_accessor("libs.", alias))
        elif value.startswith('"'):
            found.add(_accessor("libs.versions.", alias))
            found |= refs.get(alias, set())
        else:
            return None
    return found


def uses_accessor(text: str, accessor: str) -> bool:
    # `libs.spring.boot.dependencies` is another entry; `libs.versions.spring.boot.get()` is this one.
    return re.search(re.escape(accessor) + r"(?!\w)(?!\.(?!(?:get|asProvider)\b)\w)", text) is not None


def _catalog_unused_by(repo: Path, head: str, changed: str | None, projects: tuple[str, ...]) -> bool:
    catalog = _show(repo, head, CATALOG)
    accessors = catalog_accessors(changed or "", catalog or "") if catalog else None
    builds = [_show(repo, head, f"{project}/build.gradle") for project in projects]
    if accessors is None or None in builds:
        return False
    accessors -= FORMATTER_ACCESSORS
    return not any(uses_accessor(build, accessor) for build in builds for accessor in accessors)


def _unaffected(repo: Path, base: str, head: str, name: str, path: str, text: str | None) -> bool:
    if path == LOCKFILE and name in LOCK_IMPORTERS:
        return _lock_unchanged_for(repo, base, head, LOCK_IMPORTERS[name])
    if path == CATALOG and name in GRADLE_PROJECTS:
        return _catalog_unused_by(repo, head, text, GRADLE_PROJECTS[name])
    return False


def narrow_unaffected(repo: Path, base: str, head: str, changes: list[tuple[str, str | None]],
                      chosen: dict[str, bool], filters: dict[str, tuple[str, ...]]) -> dict[str, bool]:
    """Drop a suite whose only selecting changes are a lockfile or catalog edit it doesn't install or use."""
    narrowed = dict(chosen)
    for name in LOCK_IMPORTERS.keys() | GRADLE_PROJECTS.keys():
        selecting = [(p, t) for p, t in changes if selects(name, p, filters[name])]
        if narrowed[name] and all(_unaffected(repo, base, head, name, p, t) for p, t in selecting):
            narrowed[name] = False
    return narrowed


def flags_for(paths: list[str], filters: dict[str, tuple[str, ...]] = FILTERS) -> dict[str, bool]:
    return {name: any(selects(name, path, patterns) for path in paths) for name, patterns in filters.items()}


def passed_scope(repo: Path, base: str, passed: str, head: str) -> tuple[dict[str, bool], list[str]] | None:
    """Return what a pull request head selected, and the paths where the pushed tree differs from it.

    `passed` is the head of the pull request the push merged, and `base` the branch before the push.
    None when git cannot compare the commits.
    """
    try:
        fork = subprocess.check_output(
            ["git", "merge-base", base, passed], cwd=repo, text=True, stderr=subprocess.DEVNULL
        ).strip()
        differing = subprocess.check_output(
            ["git", "diff", "--name-only", "--no-renames", passed, head], cwd=repo, text=True, stderr=subprocess.DEVNULL
        ).splitlines()
        changes = changes_between(repo, fork, passed)
    except subprocess.CalledProcessError:
        return None
    selected = flags_for([path for path, _text in changes], PULL_REQUEST_FILTERS)
    return narrow_unaffected(repo, fork, passed, changes, selected, PULL_REQUEST_FILTERS), differing


def blank_sha(value: str | None) -> bool:
    return bool(value) and set(value) <= {"0"}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base")
    parser.add_argument("--head")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--event", default="pull_request")
    parser.add_argument("--base-ref", default="")
    parser.add_argument("--install", choices=INSTALLS)
    parser.add_argument("--flags", action="store_true")
    parser.add_argument("--codeql", action="store_true")
    parser.add_argument("--repo", type=Path, default=Path("."))
    # A commit whose ci-gate passed, such as the head of the pull request a push merged.
    parser.add_argument("--passed", default="")
    args = parser.parse_args(argv)
    if args.all or blank_sha(args.base) or release_pull_request(args.event, args.base_ref):
        tier_name = "persistence"
        chosen = {name: True for name in FILTERS}
        analysed: list[str] | None = None
    else:
        if not args.base or not args.head:
            parser.error("--base and --head are required unless --all is set")
        changes = changes_between(args.repo, args.base, args.head)
        tier_name = tier(changes)
        filters = PULL_REQUEST_FILTERS if args.event == "pull_request" else FILTERS
        analysed = [path for path, _text in changes]
        chosen = narrow_unaffected(args.repo, args.base, args.head, changes, flags_for(analysed, filters), filters)
        seen = passed_scope(args.repo, args.base, args.passed, args.head) if args.passed else None
        if seen:
            # The pull request ran a job on these inputs unless the pushed tree differs in one of them.
            ran, differing = seen
            for name in chosen:
                if ran[name] and not any(selects(name, path, FILTERS[name]) for path in differing):
                    chosen[name] = False
            if not differing:
                tier_name = "none"
                analysed = []
    print(f"tier={tier_name}")
    if args.install:
        db = "true" if runs(tier_name, args.install, args.base_ref, args.event) else "false"
        print(f"db={db}")
    if args.codeql:
        print(f"matrix={json.dumps(codeql_matrix(analysed), separators=(',', ':'))}")
    if args.flags:
        for name, value in chosen.items():
            print(f"{name}={'true' if value else 'false'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
