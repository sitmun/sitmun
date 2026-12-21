#!/usr/bin/env python3
"""Choose the database tier for a change, and whether one install runs.

Prints GitHub Actions outputs: tier=none|backend|persistence and db=true|false.
"""

from __future__ import annotations

import argparse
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

PERSISTENCE_FILES = {"tools/tests/test_backend_db_boot.sh"}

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

E2E_SHARED = (
    "e2e/fixtures/**",
    "package.json",
    "pnpm-lock.yaml",
    ".nvmrc",
    ".java-version",
    ".github/workflows/e2e.yml",
    *GRADLE_PATHS,
)

FILTERS = {
    "admin": ("sitmun-admin/**", ".nvmrc"),
    "viewer": ("sitmun-viewer/**", ".nvmrc"),
    "mobile": ("sitmun-mobile/**", ".nvmrc"),
    "backend": ("sitmun-backend/**", *GRADLE_PATHS),
    "proxy": ("sitmun-proxy/**", *GRADLE_PATHS),
    "mbtiles": ("sitmun-addons/sitmun-mbtiles/**", *GRADLE_PATHS),
    "shared": ("sitmun-common/**", *GRADLE_PATHS),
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
    ),
    "e2e_admin": (
        "sitmun-admin/**",
        "sitmun-backend/**",
        "sitmun-common/**",
        "e2e/admin/**",
        "e2e/scripts/e2e-admin.mjs",
        "e2e/scripts/e2e-backend.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.config.ts",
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
        "e2e/scripts/e2e-proxy.mjs",
        "e2e/scripts/e2e-wms-stub.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.viewer.config.ts",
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
        "e2e/scripts/e2e-proxy.mjs",
        "e2e/scripts/e2e-wms-stub.mjs",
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
        "e2e/scripts/e2e-proxy-mobile.mjs",
        "e2e/scripts/e2e-mbtiles.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.mobile.config.ts",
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
        "e2e/scripts/e2e-proxy-mobile.mjs",
        "e2e/scripts/e2e-mbtiles.mjs",
        "e2e/scripts/e2e-process.mjs",
        "e2e/playwright.mobile.config.ts",
        *E2E_SHARED,
    ),
}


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

# Lockfile importers each E2E suite installs. A lockfile change selects the suite only when the
# packages reachable from these importers change.
LOCK_IMPORTERS = {"e2e_viewer": (".", "sitmun-viewer")}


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


def narrow_by_lockfile(repo: Path, base: str, head: str, paths: list[str], chosen: dict[str, bool],
                       filters: dict[str, tuple[str, ...]]) -> dict[str, bool]:
    """Drop a suite that only the lockfile selected when its installed packages are unchanged."""
    narrowed = dict(chosen)
    for name, importers in LOCK_IMPORTERS.items():
        selecting = [path for path in paths if any(matches(path, pattern) for pattern in filters[name])]
        if narrowed[name] and selecting == [LOCKFILE] and _lock_unchanged_for(repo, base, head, importers):
            narrowed[name] = False
    return narrowed


def flags_for(paths: list[str], filters: dict[str, tuple[str, ...]] = FILTERS) -> dict[str, bool]:
    return {
        name: any(matches(path, pattern) for path in paths for pattern in patterns)
        for name, patterns in filters.items()
    }


def same_tree(repo: Path, a: str, b: str) -> bool:
    try:
        trees = {
            subprocess.check_output(
                ["git", "rev-parse", "--verify", "--quiet", f"{rev}^{{tree}}"],
                cwd=repo,
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
            for rev in (a, b)
        }
    except subprocess.CalledProcessError:
        return False
    return len(trees) == 1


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
    parser.add_argument("--repo", type=Path, default=Path("."))
    # A commit whose ci-gate passed, such as the head of the pull request a push merged.
    parser.add_argument("--passed", default="")
    args = parser.parse_args(argv)
    if args.passed and args.head and same_tree(args.repo, args.passed, args.head):
        # The pull request passed this tree: run only what its narrower scope skipped.
        tier_name = "none"
        paths = [] if blank_sha(args.base) else [p for p, _ in changes_between(args.repo, args.base, args.head)]
        pushed, pulled = flags_for(paths), flags_for(paths, PULL_REQUEST_FILTERS)
        chosen = {name: pushed[name] and not pulled[name] for name in FILTERS}
    elif args.all or blank_sha(args.base) or release_pull_request(args.event, args.base_ref):
        tier_name = "persistence"
        chosen = {name: True for name in FILTERS}
    else:
        if not args.base or not args.head:
            parser.error("--base and --head are required unless --all is set")
        changes = changes_between(args.repo, args.base, args.head)
        tier_name = tier(changes)
        filters = PULL_REQUEST_FILTERS if args.event == "pull_request" else FILTERS
        paths = [path for path, _text in changes]
        chosen = narrow_by_lockfile(args.repo, args.base, args.head, paths, flags_for(paths, filters), filters)
    print(f"tier={tier_name}")
    if args.install:
        db = "true" if runs(tier_name, args.install, args.base_ref, args.event) else "false"
        print(f"db={db}")
    if args.flags:
        for name, value in chosen.items():
            print(f"{name}={'true' if value else 'false'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
