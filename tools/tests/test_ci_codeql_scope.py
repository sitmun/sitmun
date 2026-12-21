#!/usr/bin/env python3
"""CodeQL component selector."""

from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

BIN = Path(__file__).resolve().parent.parent / "bin"
sys.path.insert(0, str(BIN))

import ci_scope as scope  # noqa: E402


class CodeqlTest(unittest.TestCase):
    """CodeQL analyses only the components a change touches."""

    def components(self, *paths: str) -> set[str]:
        return {entry["component"] for entry in scope.codeql_matrix(list(paths))}

    def test_docs_analyse_nothing(self):
        self.assertEqual(self.components("docs/x.md", "e2e/admin/login.spec.ts"), set())

    def test_each_frontend_analyses_itself(self):
        self.assertEqual(self.components("sitmun-admin/src/main.ts"), {"admin"})
        self.assertEqual(self.components("sitmun-viewer/src/main.ts"), {"viewer"})
        self.assertEqual(self.components("sitmun-mobile/sitmun-edition/src/main.ts"), {"edition"})
        self.assertEqual(self.components("sitmun-mobile/sitmun-touristic/src/main.ts"), {"touristic"})

    def test_each_java_module_analyses_itself(self):
        self.assertEqual(self.components("sitmun-backend/src/main/java/A.java"), {"backend"})
        self.assertEqual(self.components("sitmun-proxy/src/main/java/A.java"), {"proxy"})
        self.assertEqual(self.components("sitmun-addons/sitmun-mbtiles/src/main/java/A.java"), {"mbtiles"})

    def test_common_modules_reach_the_modules_that_compile_them(self):
        self.assertEqual(
            self.components("sitmun-common/sitmun-proxy-contract/src/main/java/A.java"),
            {"common", "backend", "proxy"},
        )
        self.assertEqual(
            self.components("sitmun-common/sitmun-spring-upstream/src/main/java/A.java"),
            {"common", "backend"},
        )

    def test_gradle_build_files_analyse_every_java_component(self):
        self.assertEqual(self.components("gradle/libs.versions.toml"), {"backend", "proxy", "mbtiles", "common"})

    def test_lockfile_analyses_nothing(self):
        self.assertEqual(self.components("pnpm-lock.yaml", "package.json"), set())

    def test_codeql_workflow_analyses_everything(self):
        self.assertEqual(len(scope.codeql_matrix([".github/workflows/codeql.yml"])), 8)

    def test_scope_script_analyses_nothing(self):
        # Its unit tests cover it; analysing every component proves nothing about the selector.
        self.assertEqual(self.components("tools/bin/ci_scope.py", "tools/tests/test_ci_db_scope.py"), set())

    def test_java_entries_carry_their_gradle_tasks(self):
        entries = {entry["component"]: entry for entry in scope.codeql_matrix(None)}
        self.assertEqual(entries["backend"], {
            "component": "backend", "language": "java", "gradle_tasks": ":sitmun-backend:assemble",
        })
        self.assertEqual(entries["admin"], {"component": "admin", "language": "javascript", "gradle_tasks": ""})

    def test_cli_prints_the_matrix_as_one_json_line(self):
        out = subprocess.check_output(
            [sys.executable, str(BIN / "ci_scope.py"), "--all", "--codeql"], text=True
        )
        line = next(line for line in out.splitlines() if line.startswith("matrix="))
        self.assertEqual(len(json.loads(line.removeprefix("matrix="))), 8)


if __name__ == "__main__":
    unittest.main()
