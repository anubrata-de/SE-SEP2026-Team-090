"""One spelling for the interests and skills students add, so "ML" and "machine learning" are one tag.

A term becomes a singular English noun phrase in its usual capitals: "neural  networks" → "Neural network",
"apis" → "API". The word lists are in terms.json; the frontend mock uses an identical copy
(frontend/src/mocks/terms.json, checked by tests/tags/test_terms.py).
"""

import json
import pathlib
import re
import unicodedata

from inflection import singularize

_WORDS = json.loads((pathlib.Path(__file__).parent / "terms.json").read_text(encoding="utf-8"))
_KEEP_FINAL_S = frozenset(_WORDS["keep_final_s"])  # Names and terms that only look plural.
_ALIASES: dict[str, str] = _WORDS["aliases"]
_CASING: dict[str, str] = _WORDS["casing"]

# Short words are nearly always abbreviations (AWS, GIS), and "-ics" and "-ops" words are fields (analytics, DevOps).
_PLURAL = re.compile(r"[a-z]{3,}s")
_NOT_PLURAL = re.compile(r".*(ics|ops|js)")


def _singular(word: str) -> str:
    if word in _KEEP_FINAL_S or not _PLURAL.fullmatch(word) or _NOT_PLURAL.fullmatch(word):
        return word
    return singularize(word)


def term_name(raw: str) -> str:
    """The tag name for what a student typed. Only the last word is made singular: it's the noun."""
    words = unicodedata.normalize("NFKC", raw).lower().split()
    if not words:
        return ""
    words[-1] = _singular(words[-1])
    phrase = " ".join(words)
    words = _ALIASES.get(phrase, phrase).split()
    label = " ".join(_CASING.get(word, word) for word in words)
    return label if words[0] in _CASING else label[:1].upper() + label[1:]
