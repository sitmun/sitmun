#!/usr/bin/env python3
"""Frontend i18n strings quote with each language's own marks, as Unicode CLDR lists them.

en uses “…”; ca, es, oc-aranes and pt-PT use «…»; fr uses «…» with a no-break space inside.
No language quotes with straight "…" or '…'. A straight ' as an apostrophe (l'URL) is fine.
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FILES = sorted(
    path
    for path in ROOT.glob("sitmun-*/**/src/assets/i18n/*.json")
    if "node_modules" not in path.parts
)

NBSP = " "
STRAIGHT_DOUBLE = re.compile(r'"')
STRAIGHT_SINGLE_QUOTE = re.compile(r"(?<![\w])'[^'\s][^']*'(?![\w])")
GUILLEMETS = re.compile(r"[«»]")
ENGLISH_QUOTES = re.compile(r"[“”]")


def strings(node: object, key: str = ""):
    if isinstance(node, dict):
        for child_key, child in node.items():
            yield from strings(child, f"{key}.{child_key}" if key else child_key)
    elif isinstance(node, str):
        yield key, node


def problems(language: str, value: str) -> list[str]:
    found = []
    if STRAIGHT_DOUBLE.search(value):
        found.append('straight "…"')
    if STRAIGHT_SINGLE_QUOTE.search(value):
        found.append("straight '…'")
    if language == "en":
        if GUILLEMETS.search(value):
            found.append("«…» in English; use “…”")
    else:
        if ENGLISH_QUOTES.search(value):
            found.append("“…” outside English; use «…»")
        if language == "fr" and re.search(f"«(?!{NBSP})|(?<!{NBSP})»", value):
            found.append("French «…» needs a no-break space inside")
    return found


class I18nQuotesTest(unittest.TestCase):
    def test_files_found(self) -> None:
        self.assertGreater(len(FILES), 0)

    def test_quotes_follow_the_language(self) -> None:
        failures = []
        for path in FILES:
            language = path.stem
            for key, value in strings(json.loads(path.read_text(encoding="utf-8"))):
                for problem in problems(language, value):
                    failures.append(f"{path.relative_to(ROOT)}: {key}: {problem}")
        self.assertEqual(failures, [], "\n" + "\n".join(failures))


if __name__ == "__main__":
    unittest.main()
