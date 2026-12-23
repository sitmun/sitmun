#!/usr/bin/env python3
"""Database-tier selector for the fresh-install workflows."""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

BIN = Path(__file__).resolve().parent.parent / "bin"
sys.path.insert(0, str(BIN))

import ci_scope as scope  # noqa: E402


class TierTest(unittest.TestCase):
    """Only changelogs and the database test harness select the database tier."""

    def assert_tier(self, path: str, expected: str):
        self.assertEqual(scope.tier([(path, None)]), expected, path)

    def test_docs_is_none(self):
        self.assert_tier("docs/x.md", "none")

    def test_viewer_is_none(self):
        self.assert_tier("sitmun-viewer/src/app.ts", "none")

    def test_shipped_changelog_is_persistence(self):
        self.assert_tier("sitmun-backend/src/main/resources/db/changelog/releases/1.3.1/x.yaml", "persistence")

    def test_test_changelog_is_persistence(self):
        self.assert_tier("sitmun-backend/src/test/resources/db/changelog-test/01-schema.h2.sql", "persistence")

    def test_profile_liquibase_is_persistence(self):
        for path in (
            "profiles/oracle/liquibase/x.xml",
            "profiles/postgres/liquibase/x.xml",
            "profiles/showcase/liquibase/x.yaml",
            "profiles/development/backend/liquibase/x.yaml",
        ):
            self.assert_tier(path, "persistence")

    def test_database_test_harness_is_persistence(self):
        for path in (
            ".github/workflows/test-oracle-11.yml",
            ".github/workflows/required-codelists.yml",
            ".github/actions/backend-database/action.yml",
            "tools/tests/test_backend_db_boot.sh",
        ):
            self.assert_tier(path, "persistence")

    def test_scope_selector_is_none(self):
        # Its unit tests cover it; a database run proves nothing about which jobs it selects.
        for path in ("tools/bin/ci_scope.py", "tools/tests/test_ci_db_scope.py"):
            self.assert_tier(path, "none")

    def assert_java(self, text: str, expected: str, path: str = "org/sitmun/domain/task/Task.java"):
        full = "sitmun-backend/src/main/java/" + path
        self.assertEqual(scope.tier([(full, text)]), expected, text)

    def test_entity_is_persistence(self):
        for marker in ("@Entity", "@Embeddable", "@MappedSuperclass", "@Converter(autoApply = true)"):
            self.assert_java(f"{marker}\nclass Task {{}}", "persistence")

    def test_repository_interface_is_persistence(self):
        self.assert_java("interface TaskRepository extends JpaRepository<Task, Integer> {}", "persistence")

    def test_repository_class_is_persistence(self):
        self.assert_java("public class LiteralTranslationQuerydslRepository {}", "persistence")

    def test_query_annotation_is_persistence(self):
        self.assert_java('class Foo { @Query("select 1") void q(); }', "persistence",
                         "org/sitmun/administration/service/FooService.java")

    def test_validator_in_domain_is_backend(self):
        self.assert_java("class TaskValidator { TaskRepository repository; }", "backend",
                         "org/sitmun/domain/task/TaskValidator.java")

    def test_entity_text_in_a_test_source_is_backend(self):
        path = "sitmun-backend/src/test/java/org/sitmun/domain/task/TaskTest.java"
        self.assertEqual(scope.tier([(path, "@Entity class Fake {}")]), "backend")

    def test_other_backend_resource_is_backend(self):
        self.assert_tier("sitmun-backend/src/main/resources/application.yml", "backend")

    def test_profile_application_yaml_is_none(self):
        self.assert_tier("profiles/oracle/application-oracle.yml", "none")

    def test_build_files_are_none(self):
        for path in ("build.gradle", "gradle.properties", ".java-version"):
            self.assert_tier(path, "none")

    def assert_catalog(self, changed_lines: str, expected: str):
        self.assertEqual(scope.tier([("gradle/libs.versions.toml", changed_lines)]), expected, changed_lines)

    def test_database_stack_bump_is_persistence(self):
        for lines in (
            '-spring-boot = "4.1.2"\n+spring-boot = "4.2.0"',
            '-oracle-jdbc = "19.32.0.0"\n+oracle-jdbc = "19.33.0.0"',
            '-querydsl = "5.1.0"\n+querydsl = "5.2.0"',
            '+postgresql = { module = "org.postgresql:postgresql" }',
            '-hibernate-community-dialects = { module = "org.hibernate.orm:hibernate-community-dialects" }',
            '+spring-boot-starter-liquibase = { module = "org.springframework.boot:spring-boot-starter-liquibase" }',
        ):
            self.assert_catalog(lines, "persistence")

    def test_other_catalog_bump_is_none(self):
        for lines in (
            '-guava = "33.7.2-jre"\n+guava = "33.8.0-jre"',
            '-lombok = "9.8.2"\n+lombok = "9.8.3"',
            '+spring-boot-starter-webmvc = { module = "org.springframework.boot:spring-boot-starter-webmvc" }',
        ):
            self.assert_catalog(lines, "none")

    def test_catalog_without_its_diff_is_none(self):
        self.assert_tier("gradle/libs.versions.toml", "none")


class RunsTest(unittest.TestCase):
    def test_backend_tier_skips_every_install(self):
        for install in ("postgres-12", "postgres-16", "oracle-11", "oracle-19"):
            self.assertFalse(scope.runs("backend", install, "dev", "pull_request"), install)

    def test_persistence_runs_every_install(self):
        for install in ("postgres-12", "postgres-16", "oracle-11", "oracle-19"):
            self.assertTrue(scope.runs("persistence", install, "dev", "pull_request"))

    def test_none_skips_every_install(self):
        for install in ("postgres-12", "postgres-16", "oracle-11", "oracle-19"):
            self.assertFalse(scope.runs("none", install, "dev", "pull_request"))

    def test_release_pull_request_runs_every_install(self):
        self.assertTrue(scope.runs("none", "oracle-19", "main", "pull_request"))

    def test_dispatch_runs_every_install(self):
        self.assertTrue(scope.runs("none", "postgres-12", "", "workflow_dispatch"))


class FlagTest(unittest.TestCase):
    def test_docs_select_nothing(self):
        flags = scope.flags_for(["docs/x.md"])
        self.assertTrue(all(value is False for value in flags.values()))

    def test_admin_source_selects_admin_and_its_suites(self):
        flags = scope.flags_for(["sitmun-admin/src/main.ts"])
        self.assertTrue(flags["admin"])
        self.assertTrue(flags["docker"])
        self.assertTrue(flags["e2e_admin"])
        self.assertTrue(flags["e2e_contact"])
        self.assertTrue(flags["e2e_mia"])
        self.assertFalse(flags["viewer"])
        self.assertFalse(flags["backend"])

    def test_mobile_source_selects_mobile(self):
        flags = scope.flags_for(["sitmun-mobile/sitmun-edition/src/main.ts"])
        self.assertTrue(flags["mobile"])
        self.assertFalse(flags["admin"])
        self.assertFalse(flags["viewer"])

    def test_nvmrc_selects_admin_viewer_and_mobile(self):
        flags = scope.flags_for([".nvmrc"])
        self.assertTrue(flags["admin"])
        self.assertTrue(flags["viewer"])
        self.assertTrue(flags["mobile"])
        self.assertFalse(flags["backend"])

    def test_viewer_source_selects_viewer(self):
        flags = scope.flags_for(["sitmun-viewer/src/app.ts"])
        self.assertTrue(flags["viewer"])
        self.assertTrue(flags["e2e_viewer"])
        self.assertFalse(flags["admin"])

    def test_backend_source_selects_backend_and_every_suite(self):
        flags = scope.flags_for(["sitmun-backend/src/App.java"])
        self.assertTrue(flags["backend"])
        self.assertTrue(flags["docker"])
        for name in flags:
            if name.startswith("e2e_"):
                self.assertTrue(flags[name], name)
        self.assertFalse(flags["admin"])

    def test_proxy_source_selects_proxy(self):
        flags = scope.flags_for(["sitmun-proxy/src/Proxy.java"])
        self.assertTrue(flags["proxy"])
        self.assertTrue(flags["e2e_viewer"])
        self.assertTrue(flags["e2e_mobile_web"])
        self.assertFalse(flags["backend"])

    def test_mbtiles_source_selects_mbtiles(self):
        flags = scope.flags_for(["sitmun-addons/sitmun-mbtiles/src/Tiles.java"])
        self.assertTrue(flags["mbtiles"])
        self.assertTrue(flags["docker"])
        self.assertTrue(flags["e2e_mobile_android"])
        self.assertFalse(flags["proxy"])

    def test_common_source_selects_shared(self):
        flags = scope.flags_for(["sitmun-common/src/Shared.java"])
        self.assertTrue(flags["shared"])
        self.assertTrue(flags["e2e_admin"])
        self.assertFalse(flags["backend"])

    def test_catalog_selects_gradle_consumers(self):
        flags = scope.flags_for(["gradle/libs.versions.toml"])
        for name in ("backend", "proxy", "mbtiles", "shared"):
            self.assertTrue(flags[name], name)
        for name in flags:
            if name.startswith("e2e_"):
                self.assertTrue(flags[name], name)
        self.assertFalse(flags["admin"])
        self.assertFalse(flags["docker"])

    def test_dictionary_inputs_select_the_dictionary(self):
        for path in (
            "tools/dictionary/dictionary.json",
            "tools/bin/check_data_dictionary.py",
            "tools/bin/check_data_dictionary_clients.mjs",
            "tools/bin/data_dictionary_lib.py",
            "tools/bin/seed_data_dictionary.py",
            "tools/bin/testdata/data_dictionary/md5/columns",
            "sitmun-backend/src/main/java/org/sitmun/domain/task/Task.java",
            "sitmun-admin/src/app/app.component.ts",
            "sitmun-viewer/src/app/app.component.ts",
        ):
            self.assertTrue(scope.flags_for([path])["dictionary"], path)

    def test_other_changes_skip_the_dictionary(self):
        for path in (
            "docs/x.md",
            "e2e/admin/login.spec.ts",
            "sitmun-admin/package.json",
            "sitmun-mobile/sitmun-edition/src/main.ts",
            "sitmun-proxy/src/main/java/A.java",
            "gradle/libs.versions.toml",
        ):
            self.assertFalse(scope.flags_for([path])["dictionary"], path)

    def test_pull_request_skips_android_for_server_side_changes(self):
        for path in (
            "sitmun-backend/src/main/java/A.java",
            "sitmun-proxy/src/main/java/A.java",
            "sitmun-addons/x/build.gradle",
            "sitmun-common/sitmun-proxy-contract/A.java",
            "gradle/libs.versions.toml",
            "build.gradle",
        ):
            self.assertTrue(scope.flags_for([path])["e2e_mobile_android"], path)
            self.assertFalse(scope.flags_for([path], scope.PULL_REQUEST_FILTERS)["e2e_mobile_android"], path)

    def test_pull_request_runs_android_for_mobile_side_changes(self):
        for path in (
            "sitmun-mobile/sitmun-edition/src/main.ts",
            "e2e/mobile/edition-auth.spec.ts",
            "e2e/mobile/android/flows/login.yaml",
            "e2e/scripts/e2e-mobile-android.mjs",
            "e2e/scripts/android-backup-check.mjs",
            "e2e/scripts/e2e-mobile-gateway.mjs",
            "e2e/scripts/e2e-backend-mobile.mjs",
            "e2e/playwright.mobile.config.ts",
            "pnpm-lock.yaml",
            ".java-version",
            ".github/workflows/e2e.yml",
        ):
            self.assertTrue(scope.flags_for([path])["e2e_mobile_android"], path)
            self.assertTrue(scope.flags_for([path], scope.PULL_REQUEST_FILTERS)["e2e_mobile_android"], path)

    def test_pull_request_scope_differs_only_for_android(self):
        differ = [name for name in scope.FILTERS if scope.FILTERS[name] != scope.PULL_REQUEST_FILTERS[name]]
        self.assertEqual(differ, ["e2e_mobile_android"])

    def test_gate_workflow_selects_nothing(self):
        # ci-gate.yml only wires the jobs; e2e.yml and ci-docker.yml run them and select their own.
        flags = scope.flags_for([".github/workflows/ci-gate.yml"])
        self.assertEqual({name for name, value in flags.items() if value}, set())

    def test_suite_runner_selects_every_e2e_suite(self):
        flags = scope.flags_for([".github/workflows/e2e.yml"])
        self.assertEqual({name for name, value in flags.items() if value}, {n for n in flags if n.startswith("e2e_")})

    def assert_selected(self, path: str, expected: set[str]):
        flags = scope.flags_for([path])
        self.assertEqual({name for name, value in flags.items() if value}, expected, path)

    def test_java_test_sources_select_no_suite_and_no_image(self):
        # The suites start bootRun and the images build with -x check: neither compiles a test.
        self.assert_selected("sitmun-backend/src/test/java/org/sitmun/FooTest.java", {"backend", "dictionary"})
        self.assert_selected("sitmun-proxy/src/test/java/org/sitmun/FooTest.java", {"proxy"})
        self.assert_selected("sitmun-addons/sitmun-mbtiles/src/test/java/FooTest.java", {"mbtiles"})
        self.assert_selected("sitmun-common/sitmun-proxy-contract/src/test/java/FooTest.java", {"shared"})

    def test_test_resources_still_select_the_suites(self):
        # The suites boot H2 from the test changelog.
        flags = scope.flags_for(["sitmun-backend/src/test/resources/db/changelog-test/01-schema.h2.sql"])
        for name in flags:
            if name.startswith("e2e_") or name == "docker":
                self.assertTrue(flags[name], name)

    def test_app_unit_specs_select_no_suite_and_no_image(self):
        self.assert_selected("sitmun-admin/src/app/x.component.spec.ts", {"admin", "dictionary"})
        self.assert_selected("sitmun-viewer/src/app/x.spec.ts", {"viewer", "dictionary"})
        self.assert_selected("sitmun-mobile/sitmun-edition/src/app/x.spec.ts", {"mobile"})
        self.assertTrue(scope.flags_for(["e2e/admin/forms/x.spec.ts"])["e2e_admin"])

    def test_component_notes_select_no_suite(self):
        # They still select the image build, which a lockfile or catalog change does not select by itself.
        self.assert_selected("sitmun-admin/CHANGELOG.md", {"admin", "docker"})
        self.assert_selected("sitmun-backend/README.md", {"backend", "dictionary", "docker"})
        self.assert_selected("sitmun-mobile/sitmun-edition/CHANGELOG.md", {"mobile"})
        self.assert_selected("sitmun-addons/sitmun-mbtiles/CHANGELOG.md", {"mbtiles", "docker"})

    def test_component_workflow_selects_only_its_job(self):
        for job in ("admin", "viewer", "mobile", "backend", "proxy", "mbtiles", "shared"):
            flags = scope.flags_for([f".github/workflows/ci-{job}.yml"])
            self.assertEqual({name for name, value in flags.items() if value}, {job})

    def test_gradle_setup_selects_every_job_that_uses_it(self):
        path = ".github/actions/setup-gradle/action.yml"
        users = {"backend", "proxy", "mbtiles", "shared", "docker", "dictionary"}
        users |= {name for name in scope.FILTERS if name.startswith("e2e_")}
        for filters in (scope.FILTERS, scope.PULL_REQUEST_FILTERS):
            flags = scope.flags_for([path], filters)
            self.assertEqual({name for name, value in flags.items() if value}, users)

    def test_docker_workflow_selects_only_docker(self):
        flags = scope.flags_for([".github/workflows/ci-docker.yml"])
        self.assertEqual({name for name, value in flags.items() if value}, {"docker"})

    def test_docker_file_selects_only_docker(self):
        flags = scope.flags_for(["docker/backend/Dockerfile"])
        self.assertTrue(flags["docker"])
        self.assertFalse(flags["backend"])

    def test_admin_e2e_spec_selects_only_that_suite(self):
        flags = scope.flags_for(["e2e/admin/login.spec.ts"])
        self.assertTrue(flags["e2e_admin"])
        self.assertFalse(flags["e2e_viewer"])
        self.assertFalse(flags["admin"])

    def test_wms_stub_script_selects_the_suites_that_start_it(self):
        flags = scope.flags_for(["e2e/scripts/e2e-wms-stub.mjs"])
        selected = {name for name, value in flags.items() if value}
        self.assertEqual(selected, {"e2e_admin", "e2e_viewer", "e2e_mia", "e2e_mobile_android"})

    def test_viewer_playwright_config_selects_viewer_suite_only(self):
        flags = scope.flags_for(["e2e/playwright.viewer.config.ts"])
        selected = {name for name, value in flags.items() if value}
        self.assertEqual(selected, {"e2e_viewer"})


def _git(repo: Path, *args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=repo, text=True).strip()


def _commit(repo: Path, path: str, text: str, message: str) -> str:
    target = repo / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", message)
    return _git(repo, "rev-parse", "HEAD")


LOCK = """---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.15.0
        version: 12.15.0

packages:

snapshots:

---
lockfileVersion: '9.0'

catalogs:
  default:
    codemirror:
      specifier: 6.0.1
      version: 6.0.1

importers:

  .:
    devDependencies:
      '@playwright/test':
        specifier: 1.65.0
        version: 1.65.0

  sitmun-admin:
    dependencies:
      codemirror:
        specifier: 'catalog:'
        version: 6.0.1

  sitmun-mobile/sitmun-edition:
    dependencies:
      '@capacitor/core':
        specifier: 8.6.0
        version: 8.6.0

  sitmun-viewer:
    dependencies:
      ol:
        specifier: 10.0.0
        version: 10.0.0(proj4@2.1.0)

packages:

  codemirror@6.0.1:
    resolution: {integrity: sha512-a}

snapshots:

  '@playwright/test@1.65.0':
    dependencies:
      playwright: 1.65.0

  '@capacitor/core@8.6.0': {}

  codemirror@6.0.1: {}

  ol@10.0.0(proj4@2.1.0):
    dependencies:
      rbush: 4.0.1
      shim: string-width@4.2.3

  playwright@1.65.0: {}

  rbush@4.0.1: {}

  string-width@4.2.3: {}
"""


class LockClosureTest(unittest.TestCase):
    """A lockfile change selects a suite only when what that suite installs changes."""

    def closure(self, text):
        return scope.lock_closure(text, ("sitmun-viewer", "."))

    def test_reaches_transitive_and_aliased_packages(self):
        self.assertEqual(
            self.closure(LOCK),
            {"pnpm@12.15.0", "@playwright/test@1.65.0", "playwright@1.65.0", "ol@10.0.0(proj4@2.1.0)", "rbush@4.0.1",
             "string-width@4.2.3"},
        )

    def test_another_app_bump_leaves_the_viewer_unchanged(self):
        bumped = LOCK.replace("6.0.1", "6.0.2")
        self.assertEqual(self.closure(bumped), self.closure(LOCK))

    def test_a_transitive_viewer_bump_changes_it(self):
        bumped = LOCK.replace("rbush: 4.0.1", "rbush: 4.0.2").replace("rbush@4.0.1: {}", "rbush@4.0.2: {}")
        self.assertNotEqual(self.closure(bumped), self.closure(LOCK))

    def test_a_root_bump_changes_it(self):
        self.assertNotEqual(self.closure(LOCK.replace("1.65.0", "1.65.2")), self.closure(LOCK))

    def test_a_package_manager_bump_changes_it(self):
        self.assertNotEqual(self.closure(LOCK.replace("12.15.0", "12.16.0")), self.closure(LOCK))

    def run_cli(self, change: str, *also: tuple[str, str]) -> dict[str, str]:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            _git(repo, "init", "-q")
            _git(repo, "config", "user.email", "ci@example.com")
            _git(repo, "config", "user.name", "ci")
            base = _commit(repo, "pnpm-lock.yaml", LOCK, "base")
            for path, text in also:
                (repo / path).parent.mkdir(parents=True, exist_ok=True)
                (repo / path).write_text(text, encoding="utf-8")
            head = _commit(repo, "pnpm-lock.yaml", change, "bump")
            out = subprocess.check_output(
                [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(repo), "--base", base, "--head", head,
                 "--flags", "--event", "pull_request", "--base-ref", "dev"],
                text=True,
            )
        return dict(line.split("=", 1) for line in out.splitlines())

    def test_cli_skips_viewer_e2e_for_another_app_bump(self):
        out = self.run_cli(LOCK.replace("6.0.1", "6.0.2"))
        self.assertEqual(out["e2e_viewer"], "false")
        self.assertEqual(out["e2e_admin"], "true")

    def test_cli_selects_only_the_suite_whose_app_bumps(self):
        admin = self.run_cli(LOCK.replace("6.0.1", "6.0.2"))
        self.assertEqual((admin["e2e_admin"], admin["e2e_mobile_web"]), ("true", "false"))
        mobile = self.run_cli(LOCK.replace("8.6.0", "8.6.3"))
        self.assertEqual((mobile["e2e_admin"], mobile["e2e_viewer"], mobile["e2e_mobile_web"]), ("false", "false", "true"))
        self.assertEqual(mobile["e2e_mobile_android"], "true")
        viewer = self.run_cli(LOCK.replace("rbush: 4.0.1", "rbush: 4.0.2").replace("rbush@4.0.1: {}", "rbush@4.0.2: {}"))
        self.assertEqual((viewer["e2e_admin"], viewer["e2e_mobile_web"]), ("false", "false"))
        self.assertEqual(viewer["e2e_mobile_android"], "false")

    def test_cli_runs_the_app_job_whose_packages_change(self):
        viewer_bump = LOCK.replace("rbush: 4.0.1", "rbush: 4.0.2").replace("rbush@4.0.1: {}", "rbush@4.0.2: {}")
        for bump, expected in (
            (LOCK.replace("6.0.1", "6.0.2"), "admin"),
            (viewer_bump, "viewer"),
            (LOCK.replace("8.6.0", "8.6.3"), "mobile"),
        ):
            out = self.run_cli(bump)
            self.assertEqual([n for n in ("admin", "viewer", "mobile") if out[n] == "true"], [expected])

    def test_cli_skips_the_app_jobs_for_a_root_bump(self):
        out = self.run_cli(LOCK.replace("1.65.0", "1.65.2"))
        self.assertEqual({out[n] for n in ("admin", "viewer", "mobile")}, {"false"})

    def test_cli_runs_every_suite_for_a_root_bump(self):
        out = self.run_cli(LOCK.replace("1.65.0", "1.65.2"))
        self.assertEqual({out[n] for n in ("e2e_admin", "e2e_viewer", "e2e_mobile_web")}, {"true"})

    def test_cli_runs_viewer_e2e_for_a_viewer_bump(self):
        out = self.run_cli(LOCK.replace("rbush: 4.0.1", "rbush: 4.0.2").replace("rbush@4.0.1: {}", "rbush@4.0.2: {}"))
        self.assertEqual(out["e2e_viewer"], "true")

    def test_cli_runs_viewer_e2e_when_another_viewer_input_changes(self):
        out = self.run_cli(LOCK.replace("6.0.1", "6.0.2"), ("sitmun-viewer/src/main.ts", "x\n"))
        self.assertEqual(out["e2e_viewer"], "true")

    def test_cli_skips_viewer_e2e_for_another_app_bump_with_a_viewer_unit_spec(self):
        out = self.run_cli(LOCK.replace("6.0.1", "6.0.2"), ("sitmun-viewer/src/app/x.spec.ts", "x\n"))
        self.assertEqual((out["viewer"], out["e2e_viewer"]), ("true", "false"))


CATALOG_TOML = """[versions]
spring-boot = "4.1.2"
spotless = "8.12.0"
google-java-format = "1.28.0"
guava = "33.7.2-jre"
dom4j = "2.1.0"
okhttp = "5.5.0"

[libraries]
spring-boot-dependencies = { module = "org.springframework.boot:spring-boot-dependencies", version.ref = "spring-boot" }
guava = { module = "com.google.guava:guava", version.ref = "guava" }
dom4j = { module = "org.dom4j:dom4j", version.ref = "dom4j" }
okhttp = { module = "com.squareup.okhttp3:okhttp", version.ref = "okhttp" }

[plugins]
spring-boot = { id = "org.springframework.boot", version.ref = "spring-boot" }
spotless = { id = "com.diffplug.spotless", version.ref = "spotless" }
"""

BUILD_FILES = {
    "build.gradle": "plugins {\n    alias(libs.plugins.spotless) apply false\n}\n",
    "sitmun-backend/build.gradle": "plugins {\n  alias libs.plugins.spring.boot\n  alias libs.plugins.spotless\n}\n"
                                   "spotless {\n  java { googleJavaFormat(libs.versions.google.java.format.get()) }\n}\n"
                                   "dependencies {\n  implementation libs.guava\n}\n",
    "sitmun-addons/sitmun-mbtiles/build.gradle": "dependencies {\n  implementation libs.dom4j\n}\n",
    "sitmun-proxy/build.gradle": "dependencies {\n  implementation platform(libs.spring.boot.dependencies)\n  implementation libs.okhttp\n}\n",
    "sitmun-common/sitmun-proxy-contract/build.gradle": "dependencies {}\n",
    "sitmun-common/sitmun-spring-upstream/build.gradle": "dependencies {}\n",
}


class CatalogScopeTest(unittest.TestCase):
    """A catalog change selects an E2E suite only when a Gradle project the suite runs uses it."""

    def test_a_version_reaches_the_entries_that_use_it(self):
        self.assertEqual(
            scope.catalog_accessors('-guava = "33.7.2-jre"\n+guava = "33.8.0-jre"', CATALOG_TOML),
            {"libs.versions.guava", "libs.guava"},
        )

    def test_a_plugin_line_names_the_plugin(self):
        line = '+spotless = { id = "com.diffplug.spotless", version.ref = "spotless" }'
        self.assertEqual(scope.catalog_accessors(line, CATALOG_TOML), {"libs.plugins.spotless"})

    def test_a_line_it_cannot_read_is_unknown(self):
        self.assertIsNone(scope.catalog_accessors("+[bundles]", CATALOG_TOML))

    def test_a_longer_accessor_is_not_a_use(self):
        self.assertFalse(scope.uses_accessor("implementation platform(libs.spring.boot.dependencies)",
                                             "libs.spring.boot"))
        self.assertTrue(scope.uses_accessor("x = libs.versions.spring.boot.get()", "libs.versions.spring.boot"))
        self.assertTrue(scope.uses_accessor("alias libs.plugins.spring.boot\n", "libs.plugins.spring.boot"))

    def run_cli(self, old: str, new: str, event: str = "pull_request") -> dict[str, str]:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            _git(repo, "init", "-q")
            _git(repo, "config", "user.email", "ci@example.com")
            _git(repo, "config", "user.name", "ci")
            for path, text in BUILD_FILES.items():
                (repo / path).parent.mkdir(parents=True, exist_ok=True)
                (repo / path).write_text(text, encoding="utf-8")
            base = _commit(repo, "gradle/libs.versions.toml", CATALOG_TOML, "base")
            head = _commit(repo, "gradle/libs.versions.toml", CATALOG_TOML.replace(old, new), "bump")
            out = subprocess.check_output(
                [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(repo), "--base", base, "--head", head,
                 "--flags", "--event", event, "--base-ref", "dev"],
                text=True,
            )
        return dict(line.split("=", 1) for line in out.splitlines())

    def test_cli_skips_viewer_e2e_for_a_formatter_bump(self):
        out = self.run_cli('spotless = "8.12.0"', 'spotless = "8.13.0"')
        self.assertEqual(out["e2e_viewer"], "false")
        self.assertEqual(out["backend"], "true")

    def test_cli_skips_viewer_e2e_for_a_formatter_version_bump(self):
        self.assertEqual(self.run_cli('google-java-format = "1.28.0"', 'google-java-format = "1.29.0"')["e2e_viewer"], "false")

    def test_cli_skips_viewer_e2e_for_an_mbtiles_library(self):
        self.assertEqual(self.run_cli('dom4j = "2.1.0"', 'dom4j = "2.2.0"')["e2e_viewer"], "false")

    def test_cli_runs_viewer_e2e_for_a_backend_library(self):
        self.assertEqual(self.run_cli('guava = "33.7.2-jre"', 'guava = "33.8.0-jre"')["e2e_viewer"], "true")

    def test_cli_selects_suites_by_the_projects_they_run(self):
        mbtiles = self.run_cli('dom4j = "2.1.0"', 'dom4j = "2.2.0"')
        self.assertEqual((mbtiles["e2e_admin"], mbtiles["e2e_mobile_web"]), ("false", "true"))
        proxy = self.run_cli('okhttp = "5.5.0"', 'okhttp = "5.5.1"')
        self.assertEqual((proxy["e2e_admin"], proxy["e2e_viewer"], proxy["e2e_mobile_web"]), ("false", "true", "true"))
        backend = self.run_cli('guava = "33.7.2-jre"', 'guava = "33.8.0-jre"')
        self.assertEqual({backend[n] for n in ("e2e_admin", "e2e_viewer", "e2e_mobile_web")}, {"true"})
        formatter = self.run_cli('spotless = "8.12.0"', 'spotless = "8.13.0"')
        self.assertEqual({formatter[n] for n in ("e2e_admin", "e2e_viewer", "e2e_mobile_web")}, {"false"})

    def test_cli_selects_android_e2e_by_the_projects_it_runs_after_the_merge(self):
        self.assertEqual(self.run_cli('dom4j = "2.1.0"', 'dom4j = "2.2.0"', "push")["e2e_mobile_android"], "true")
        self.assertEqual(self.run_cli('spotless = "8.12.0"', 'spotless = "8.13.0"', "push")["e2e_mobile_android"], "false")

    def test_cli_runs_viewer_e2e_for_a_spring_boot_bump(self):
        self.assertEqual(self.run_cli('spring-boot = "4.1.2"', 'spring-boot = "4.1.3"')["e2e_viewer"], "true")

    def test_cli_runs_viewer_e2e_for_a_line_it_cannot_read(self):
        out = self.run_cli("[plugins]", "# plugins\n[plugins]")
        self.assertEqual(out["e2e_viewer"], "true")


class DeletedEntityTest(unittest.TestCase):
    def test_cli_reads_a_deleted_entity_from_the_base_commit(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            _git(repo, "init", "-q")
            _git(repo, "config", "user.email", "ci@example.com")
            _git(repo, "config", "user.name", "ci")
            path = "sitmun-backend/src/main/java/org/sitmun/domain/task/Task.java"
            base = _commit(repo, path, "@Entity\nclass Task {}\n", "add")
            (repo / path).unlink()
            _git(repo, "add", "-A")
            _git(repo, "commit", "-q", "-m", "delete")
            head = _git(repo, "rev-parse", "HEAD")
            self.assertEqual(scope.changes_tier(repo, base, head), "persistence")


class CatalogDiffTest(unittest.TestCase):
    def bump(self, before: str, after: str) -> str:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            _git(repo, "init", "-q")
            _git(repo, "config", "user.email", "ci@example.com")
            _git(repo, "config", "user.name", "ci")
            catalog = "[versions]\n{}\nguava = \"33.7.2-jre\"\n"
            base = _commit(repo, "gradle/libs.versions.toml", catalog.format(before), "base")
            head = _commit(repo, "gradle/libs.versions.toml", catalog.format(after), "bump")
            return scope.changes_tier(repo, base, head)

    def test_cli_reads_the_changed_catalog_lines(self):
        self.assertEqual(self.bump('spring-boot = "4.1.2"', 'spring-boot = "4.2.0"'), "persistence")

    def test_cli_ignores_unchanged_database_pins(self):
        self.assertEqual(self.bump('spring-boot = "4.1.2"\nlombok = "9.8.2"', 'spring-boot = "4.1.2"\nlombok = "9.8.3"'), "none")


class PassedTreeTest(unittest.TestCase):
    """A push whose tree a pull request head already passed selects nothing."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self._tmp.name)
        _git(self.repo, "init", "-q")
        _git(self.repo, "config", "user.email", "ci@example.com")
        _git(self.repo, "config", "user.name", "ci")
        self.base = _commit(self.repo, "docs/x.md", "x\n", "base")
        _git(self.repo, "checkout", "-q", "-b", "feature")
        self.pr_head = _commit(self.repo, "sitmun-backend/src/main/java/Foo.java", "class Foo {}\n", "pr")
        _git(self.repo, "checkout", "-q", "-")
        _git(self.repo, "merge", "-q", "--squash", "feature")
        _git(self.repo, "commit", "-q", "-m", "squash")
        self.squashed = _git(self.repo, "rev-parse", "HEAD")

    def tearDown(self):
        self._tmp.cleanup()

    def run_cli(self, *extra: str) -> dict[str, str]:
        out = subprocess.check_output(
            [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(self.repo),
             "--base", self.base, "--head", self.squashed, "--flags", *extra],
            text=True,
        )
        return dict(line.split("=", 1) for line in out.splitlines())

    def test_release_pull_request_selects_everything(self):
        out = subprocess.check_output(
            [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(self.repo), "--base", self.base,
             "--head", self.base, "--flags", "--event", "pull_request", "--base-ref", "main"],
            text=True,
        )
        flags = dict(line.split("=", 1) for line in out.splitlines())
        self.assertEqual(flags.pop("tier"), "persistence")
        self.assertEqual(set(flags.values()), {"true"})

    def test_all_selects_everything(self):
        # A manual ci-gate run passes --all: the release runs it on the commit it tags.
        for extra in ((), ("--base", self.base, "--head", self.squashed, "--passed", self.pr_head, "--event", "push")):
            out = subprocess.check_output(
                [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(self.repo), "--all", "--flags", *extra],
                text=True,
            )
            flags = dict(line.split("=", 1) for line in out.splitlines())
            self.assertEqual(flags.pop("tier"), "persistence")
            self.assertEqual(sorted(flags), sorted(scope.FILTERS))
            self.assertEqual(set(flags.values()), {"true"})

    def test_pull_request_into_dev_keeps_the_diff_scope(self):
        out = self.run_cli("--event", "pull_request", "--base-ref", "dev")
        self.assertEqual(out["backend"], "true")
        self.assertEqual(out["admin"], "false")

    def test_pull_request_into_dev_skips_android_for_backend_changes(self):
        self.assertEqual(self.run_cli("--event", "pull_request", "--base-ref", "dev")["e2e_mobile_android"], "false")
        self.assertEqual(self.run_cli("--event", "push")["e2e_mobile_android"], "true")

    def test_same_tree_selects_only_what_the_pull_request_skipped(self):
        out = self.run_cli("--passed", self.pr_head, "--event", "push")
        self.assertEqual(out.pop("tier"), "none")
        self.assertEqual(out.pop("e2e_mobile_android"), "true")
        self.assertEqual(set(out.values()), {"false"})

    def test_same_tree_selects_nothing_when_the_pull_request_ran_android(self):
        _git(self.repo, "checkout", "-q", "-b", "mobile")
        head = _commit(self.repo, "sitmun-mobile/sitmun-edition/src/main.ts", "x\n", "mobile")
        _commit(self.repo, "sitmun-backend/src/main/java/Bar.java", "class Bar {}\n", "backend")
        head = _git(self.repo, "rev-parse", "HEAD")
        _git(self.repo, "checkout", "-q", "-")
        _git(self.repo, "merge", "-q", "--squash", "mobile")
        _git(self.repo, "commit", "-q", "-m", "squash mobile")
        merged = _git(self.repo, "rev-parse", "HEAD")
        out = subprocess.check_output(
            [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(self.repo), "--base", self.squashed,
             "--head", merged, "--passed", head, "--event", "push", "--flags"],
            text=True,
        )
        flags = dict(line.split("=", 1) for line in out.splitlines())
        self.assertEqual(flags.pop("tier"), "none")
        self.assertEqual(set(flags.values()), {"false"})

    def merge_behind(self, path: str) -> dict[str, str]:
        """Flags for the push that merges the backend pull request after `path` changed on the base branch."""
        _git(self.repo, "reset", "-q", "--hard", self.base)
        before = _commit(self.repo, path, "x\n", "another merge")
        _git(self.repo, "merge", "-q", "--squash", "feature")
        _git(self.repo, "commit", "-q", "-m", "squash behind")
        out = subprocess.check_output(
            [sys.executable, str(BIN / "ci_scope.py"), "--repo", str(self.repo), "--base", before,
             "--head", _git(self.repo, "rev-parse", "HEAD"), "--passed", self.pr_head, "--event", "push", "--flags"],
            text=True,
        )
        return dict(line.split("=", 1) for line in out.splitlines())

    def selected(self, flags: dict[str, str]) -> set[str]:
        return {name for name, value in flags.items() if value == "true"}

    def test_behind_by_an_unrelated_file_selects_only_what_the_pull_request_skipped(self):
        flags = self.merge_behind("docs/y.md")
        self.assertEqual(flags.pop("tier"), "backend")
        self.assertEqual(self.selected(flags), {"e2e_mobile_android"})

    def test_behind_by_another_component_selects_the_jobs_both_changes_reach(self):
        flags = self.merge_behind("sitmun-admin/src/main.ts")
        flags.pop("tier")
        # The pull request ran these on its own tree, but not with the admin change under them.
        self.assertEqual(
            self.selected(flags), {"docker", "dictionary", "e2e_admin", "e2e_contact", "e2e_mia", "e2e_mobile_android"}
        )

    def test_behind_by_the_same_component_keeps_the_diff_scope(self):
        flags = self.merge_behind("sitmun-backend/src/main/java/Other.java")
        self.assertEqual(self.selected(flags), self.selected(self.run_cli("--event", "push")))

    def test_different_tree_keeps_the_diff_scope(self):
        out = self.run_cli("--passed", self.base)
        self.assertEqual(out["tier"], "backend")
        self.assertEqual(out["backend"], "true")

    def test_unknown_passed_commit_keeps_the_diff_scope(self):
        out = self.run_cli("--passed", "0123456789abcdef0123456789abcdef01234567")
        self.assertEqual(out["backend"], "true")

    def test_empty_passed_keeps_the_diff_scope(self):
        out = self.run_cli("--passed", "")
        self.assertEqual(out["backend"], "true")


if __name__ == "__main__":
    unittest.main()
