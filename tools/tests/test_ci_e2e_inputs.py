#!/usr/bin/env python3
"""Every harness file an E2E suite loads or starts selects that suite.

A file missing from a suite's filter can change without running the suite, and nothing goes red.
"""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "bin"))

from ci_scope import FILTERS, flags_for  # noqa: E402

# What .github/workflows/e2e.yml runs for each suite.
ENTRY = {
    "e2e_admin": "e2e/playwright.config.ts",
    "e2e_viewer": "e2e/playwright.viewer.config.ts",
    "e2e_contact": "e2e/playwright.application-contact.config.ts",
    "e2e_mia": "e2e/playwright.mia-cross.config.ts",
    "e2e_mobile_web": "e2e/playwright.mobile.config.ts",
    "e2e_mobile_android": "e2e/scripts/e2e-mobile-android.mjs",
}

IMPORT = re.compile(r"""(?:from|import\()\s*['"](\.{1,2}/[^'"]+)['"]""")
SCRIPT = re.compile(r"""['"](?:pnpm run )?(e2e:[a-z0-9:-]+)['"]""")
NODE = re.compile(r"^node (\S+\.mjs)$")


def loaded(entry: str) -> set[str]:
    """Return the harness files an entry imports or starts through `pnpm run`, transitively."""
    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
    seen: set[str] = set()
    todo = [entry]
    while todo:
        path = todo.pop()
        if path in seen or not (ROOT / path).is_file():
            continue
        seen.add(path)
        text = (ROOT / path).read_text(encoding="utf-8")
        for target in IMPORT.findall(text):
            todo.append((Path(path).parent / target).resolve().relative_to(ROOT).as_posix())
        for name in SCRIPT.findall(text):
            command = NODE.match(scripts.get(name, ""))
            if command:
                todo.append(command.group(1))
    return seen


class E2eInputsTest(unittest.TestCase):
    def test_every_suite_has_an_entry(self):
        self.assertEqual(sorted(ENTRY), sorted(name for name in FILTERS if name.startswith("e2e_")))

    def test_every_loaded_file_selects_its_suite(self):
        missing = [
            f"{suite}: {path}"
            for suite, entry in ENTRY.items()
            for path in sorted(loaded(entry))
            if not flags_for([path])[suite]
        ]
        self.assertEqual(missing, [])

    def test_the_walk_follows_imports_and_started_scripts(self):
        files = loaded(ENTRY["e2e_viewer"])
        self.assertIn("e2e/ports.mjs", files)
        self.assertIn("e2e/scripts/e2e-backend.mjs", files)
        self.assertIn("e2e/scripts/e2e-h2-changelog.mjs", files)

    def test_no_harness_file_reads_what_selects_no_suite(self):
        # Java test sources, app unit specs and component notes select no suite (ci_scope.selects).
        named = re.compile(r"src/test/java|\.spec\.ts\b|CHANGELOG\.md|README\.md")
        found = [
            f"{path}: {line.strip()}"
            for path in sorted({p for entry in ENTRY.values() for p in loaded(entry)})
            if path.startswith("e2e/scripts/")
            for line in (ROOT / path).read_text(encoding="utf-8").splitlines()
            if named.search(line) and not line.strip().startswith(("//", "*", "/*"))
        ]
        self.assertEqual(found, [])


class AndroidShardsTest(unittest.TestCase):
    """CI splits the Android flows over jobs; a flow in no shard would never run."""

    FLOWS = ROOT / "e2e" / "mobile" / "android"

    def shards(self) -> list[list[str]]:
        return json.loads((self.FLOWS / "shards.json").read_text(encoding="utf-8"))

    def test_every_flow_is_in_one_shard(self):
        listed = [flow for shard in self.shards() for flow in shard]
        self.assertEqual(sorted(listed), sorted(path.stem for path in self.FLOWS.glob("*.yaml")))

    def test_the_workflow_runs_every_shard(self):
        workflow = (ROOT / ".github" / "workflows" / "e2e.yml").read_text(encoding="utf-8")
        run = re.findall(r'"shard":"(\d+)"', workflow)
        self.assertEqual(run, [str(n) for n in range(1, len(self.shards()) + 1)])


class BrowserShardsTest(unittest.TestCase):
    """CI runs the Admin and Viewer suites as two jobs each, split by Playwright's --shard."""

    WORKFLOW = (ROOT / ".github" / "workflows" / "e2e.yml").read_text(encoding="utf-8")

    def test_admin_and_viewer_run_in_shards(self):
        sharded = re.search(r"contains\(fromJSON\('(\[[^']+\])'\), inputs\.suite\)\s+&& format\('\[\{\{\"suite", self.WORKFLOW)
        self.assertIsNotNone(sharded, "no list of sharded suites in the matrix")
        self.assertEqual(json.loads(sharded.group(1)), ["admin", "viewer", "mobile_android"])

    def test_each_browser_shard_runs_its_part_of_the_suite(self):
        shards = len(re.findall(r'"shard":"(\d+)"', self.WORKFLOW))
        for script in ("e2e", "e2e:viewer"):
            with self.subTest(script=script):
                self.assertIn(f'pnpm run {script} --shard="$SHARD/{shards}"', self.WORKFLOW)

    def test_each_shard_uploads_its_own_artifact(self):
        names = re.findall(r"name: (playwright-.*-artifacts)", self.WORKFLOW)
        self.assertTrue(names)
        for name in names:
            with self.subTest(name=name):
                self.assertIn("matrix.shard", name)



if __name__ == "__main__":
    unittest.main()
