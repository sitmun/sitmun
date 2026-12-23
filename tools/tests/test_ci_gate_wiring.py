#!/usr/bin/env python3
"""ci-gate wires every scope flag to a job that the gate requires.

A wrong output name or `if:` would skip a job forever, and ci-gate counts skipped as passing.
"""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "bin"))

from ci_scope import FILTERS, flags_for, tier  # noqa: E402

GATE = ROOT / ".github" / "workflows" / "ci-gate.yml"

# Flag name, job id. The tier flag selects required-codelists.
WIRING = [(name, name.replace("_", "-")) for name in FILTERS] + [("tier", "required-codelists")]


def job_block(text: str, job: str) -> list[str]:
    """Stripped lines of one job under jobs:, from its id to the next job id."""
    match = re.search(rf"^  {re.escape(job)}:\n((?:(?!  \S).*\n|\n)*)", text, re.MULTILINE)
    return [line.strip() for line in match.group(1).splitlines()] if match else []


def problems(text: str) -> list[str]:
    """Return one message per missing piece of wiring, empty when every flag is wired."""
    lines = [line.strip() for line in text.splitlines()]
    # The gate's own list is the longest needs: line.
    needs = max((line for line in lines if line.startswith("needs: [")), key=len, default="")
    found = []
    for flag, job in WIRING:
        expected = {
            f"{flag}: ${{{{ steps.filter.outputs.{flag} }}}}": "changes.outputs",
            f"{job.upper().replace('-', '_')}: ${{{{ needs.{job}.result }}}}": "ci-gate env",
            f'"{job.upper().replace("-", "_")}"': "ci-gate names",
        }
        for snippet, place in expected.items():
            if not any(snippet in line for line in lines):
                found.append(f"{flag}: {place} lacks {snippet}")
        value = "persistence" if flag == "tier" else "true"
        check = f"needs.changes.outputs.{flag} == '{value}'"
        if not any(line.startswith("if:") and check in line for line in job_block(text, job)):
            found.append(f"{flag}: job {job} has no if: testing {check}")
        if not any(line.startswith("if: github.event_name == 'workflow_dispatch' ||") for line in job_block(text, job)):
            found.append(f"{flag}: job {job} does not run on every workflow_dispatch")
        if f" {job}," not in needs and f" {job}]" not in needs:
            found.append(f"{flag}: ci-gate needs: lacks {job}")
    return found


def unselected_workflows(text: str) -> list[str]:
    """Return each reusable workflow ci-gate calls whose own file does not select the job that calls it."""
    found = []
    for flag, job in WIRING:
        for line in job_block(text, job):
            called = re.match(r"uses: \./(\.github/workflows/\S+)", line)
            if not called:
                continue
            path = called.group(1)
            selected = tier([(path, None)]) == "persistence" if flag == "tier" else flags_for([path])[flag]
            if not selected:
                found.append(f"{path} does not select {job}")
    return found


class GateWiringTest(unittest.TestCase):
    def test_every_flag_is_wired(self):
        self.assertEqual(problems(GATE.read_text(encoding="utf-8")), [])

    def test_a_renamed_output_is_reported(self):
        text = GATE.read_text(encoding="utf-8").replace(
            "needs.changes.outputs.e2e_admin == 'true'", "needs.changes.outputs.e2e_admn == 'true'"
        )
        self.assertIn("e2e_admin: job e2e-admin has no if: testing needs.changes.outputs.e2e_admin == 'true'", problems(text))

    def test_a_swapped_if_is_reported(self):
        text = GATE.read_text(encoding="utf-8").replace(
            "needs.changes.outputs.e2e_viewer == 'true'", "needs.changes.outputs.e2e_admin == 'true'"
        )
        self.assertIn("e2e_viewer: job e2e-viewer has no if: testing needs.changes.outputs.e2e_viewer == 'true'", problems(text))

    def test_a_job_that_a_manual_run_could_skip_is_reported(self):
        text = GATE.read_text(encoding="utf-8").replace(
            "if: github.event_name == 'workflow_dispatch' || needs.changes.outputs.e2e_mia", "if: needs.changes.outputs.e2e_mia"
        )
        self.assertEqual(problems(text), ["e2e_mia: job e2e-mia does not run on every workflow_dispatch"])

    def test_a_manual_run_selects_everything(self):
        steps = job_block(GATE.read_text(encoding="utf-8"), "changes")
        at = steps.index('if [ "$EVENT" = "workflow_dispatch" ]; then')
        self.assertEqual(steps[at + 1], 'python3 tools/bin/ci_scope.py --all --flags >> "$GITHUB_OUTPUT"')

    def test_a_job_missing_from_the_gate_is_reported(self):
        text = GATE.read_text(encoding="utf-8").replace(" e2e-mia,", "")
        self.assertIn("e2e_mia: ci-gate needs: lacks e2e-mia", problems(text))

    def test_every_called_workflow_selects_its_job(self):
        self.assertEqual(unselected_workflows(GATE.read_text(encoding="utf-8")), [])

    def test_a_workflow_outside_its_filter_is_reported(self):
        text = GATE.read_text(encoding="utf-8").replace("ci-admin.yml", "ci-admin-next.yml")
        self.assertEqual(unselected_workflows(text), [".github/workflows/ci-admin-next.yml does not select admin"])

    def test_docker_waits_for_the_module_cache(self):
        block = job_block(GATE.read_text(encoding="utf-8"), "docker")
        self.assertIn("needs: [changes, gradle-dependencies]", block)


if __name__ == "__main__":
    unittest.main()
