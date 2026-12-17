"""Tags that may name the same thing, for an admin to merge or mark as not the same.

Each pair of tags gets the strongest of these signals, from 0 to 1:
- The same term once spelling is tidied (terms.term_name): "APIs" and "API". Always a duplicate.
- One is the initials of the other: "ML" and "Machine learning", "JS" and "JavaScript".
- One is a shortened form of the other: "Sys design" and "System design", "Econ" and "Economics".
- Spelled almost the same: "Data visualisation" and "Data visualization". The share of letters that don't
  need changing (edit distance), after case and punctuation are dropped.
- Close in meaning, from the local text model when it's there: "University applications" and "College
  applications".

The thresholds come from scripts/calibrate_tag_duplicates.py, which measures them against pairs we already
know: the aliases in terms.json and the hand-labelled pairs in scripts/tag_pairs.json. Short terms carry little
meaning, so the model alone can't decide ("Python" and "Java" score higher than "ML" and "Machine learning"):
the list only suggests, and an admin decides. On those pairs the thresholds below list 55 of 58 duplicates with
5 false alarms in 370 (none among the demo tags), or 45 with 3 without the model. frontend/src/mocks/tagDuplicates.ts has the same rules without the
model.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from itertools import combinations

from app.modules.discovery.embeddings import TextModel
from app.modules.tags.constants import DuplicateSignal
from app.modules.tags.terms import term_name

# Set from scripts/calibrate_tag_duplicates.py. A pair is listed when any signal reaches its threshold.
SPELLING_MIN = 0.85
MEANING_MIN = 0.84
INITIALS_SCORE = 0.95
SHORTENED_SCORE = 0.9

_WORD = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+")
# Left out of initials: "DSA" is Data structures and algorithms.
_SMALL_WORDS = frozenset({"and", "of", "the", "for", "in", "to"})


@dataclass(frozen=True)
class Likeness:
    score: float  # 0 to 1: the strongest signal's.
    signal: DuplicateSignal


@lru_cache(maxsize=4096)
def _term(name: str) -> str:
    return term_name(name).lower()


def _letters(name: str) -> str:
    """Lower case without spaces and punctuation, keeping + and # so that C, C++ and C# stay apart."""
    return re.sub(r"[^a-z0-9+#]", "", name.lower())


def _words(name: str) -> list[str]:
    """Words that carry meaning, splitting "JavaScript" into Java and Script as well as at spaces and hyphens."""
    return [word.lower() for word in _WORD.findall(name) if word.lower() not in _SMALL_WORDS]


def initials_match(a: str, b: str) -> bool:
    """One name is the other's initials: "ML" and "Machine learning". Single letters don't count."""
    short, long = sorted((a, b), key=len)
    letters = _letters(short)
    words = _words(long)
    return len(letters) >= 2 and len(words) >= 2 and letters == "".join(word[0] for word in words)


def shortened(a: str, b: str) -> bool:
    """Each word of one name starts the same word of the other: "Sys design" and "System design", "Go" and "Golang"."""
    x, y = re.findall(r"[a-z0-9+#]+", a.lower()), re.findall(r"[a-z0-9+#]+", b.lower())
    if len(x) != len(y) or x == y:
        return False
    return all(p == q or (min(len(p), len(q)) >= 2 and (p.startswith(q) or q.startswith(p))) for p, q in zip(x, y))


def spelling(a: str, b: str) -> float:
    """1 minus the edit distance over the longer name, ignoring case, spaces and punctuation."""
    x, y = _letters(a), _letters(b)
    if not x or not y:
        return 0.0
    previous = list(range(len(y) + 1))
    for i, cx in enumerate(x, 1):
        current = [i]
        for j, cy in enumerate(y, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (cx != cy)))
        previous = current
    return 1 - previous[-1] / max(len(x), len(y))


def likeness(a: str, b: str, meaning: float | None = None) -> Likeness | None:
    """Why two tag names may be the same thing, or None. `meaning` is the model's cosine, when there is one."""
    if _term(a) == _term(b):
        return Likeness(1.0, DuplicateSignal.SAME_TERM)
    candidates: list[tuple[float, DuplicateSignal]] = []
    if initials_match(a, b):
        candidates.append((INITIALS_SCORE, DuplicateSignal.INITIALS))
    if shortened(a, b):
        candidates.append((SHORTENED_SCORE, DuplicateSignal.SHORTENED))
    shorter, longer = sorted((len(_letters(a)), len(_letters(b))))
    if longer and shorter / longer >= SPELLING_MIN:  # Otherwise the edit distance alone is too big.
        close = spelling(a, b)
        if close >= SPELLING_MIN:
            candidates.append((close, DuplicateSignal.SPELLING))
    if meaning is not None and meaning >= MEANING_MIN:
        candidates.append((meaning, DuplicateSignal.MEANING))
    return Likeness(*max(candidates, key=lambda candidate: candidate[0])) if candidates else None


def find(names: Sequence[str], model: TextModel | None) -> list[tuple[int, int, Likeness]]:
    """The pairs of `names` (as positions i < j) that may be the same thing."""
    cosines = None
    if model is not None and names:
        vectors = model.embed(list(names))
        cosines = vectors @ vectors.T
    found = []
    for i, j in combinations(range(len(names)), 2):
        pair = likeness(names[i], names[j], None if cosines is None else float(cosines[i, j]))
        if pair is not None:
            found.append((i, j, pair))
    return found
