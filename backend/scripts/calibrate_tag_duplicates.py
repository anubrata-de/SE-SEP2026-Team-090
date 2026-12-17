"""Measures the signals that list possible duplicate tags, to set the thresholds in app/modules/tags/duplicates.py.

The pairs are known answers:
- same: the hand-labelled pairs in scripts/tag_pairs.json, plus the aliases in terms.json. The aliases always
  match on the term, so they are also scored without it, as stand-ins for aliases nobody has listed yet.
- different: the hand-labelled pairs, plus every pair of demo tags (mock_data/tags.json).

For each signal it prints how the two groups score, then what each threshold would catch and how many false
alarms it would raise, then the pairs the current thresholds get wrong. A false alarm costs an admin one click
("Not the same"), so the thresholds lean towards listing. A merge is never automatic.

Run from backend/ (the model is optional: python -m app.modules.discovery.embeddings download):

    python scripts/calibrate_tag_duplicates.py [--prefix "Skill: "] [--show 10]
"""

import argparse
import json
import pathlib
import sys
from dataclasses import dataclass
from itertools import combinations

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from app.config import get_settings  # noqa: E402
from app.modules.discovery import embeddings  # noqa: E402
from app.modules.tags import duplicates  # noqa: E402
from app.modules.tags.terms import term_name  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
PAIRS = HERE / "tag_pairs.json"
TERMS = HERE.parent / "app/modules/tags/terms.json"
DEMO_TAGS = HERE.parent / "mock_data/tags.json"


@dataclass
class Pair:
    a: str
    b: str
    same: bool
    source: str  # "labelled", "alias" or "demo tags".
    same_term: bool = False
    initials: bool = False
    shortened: bool = False
    spelling: float = 0.0
    meaning: float | None = None

    def listed(self, spelling_min: float, meaning_min: float, use_term: bool = True) -> bool:
        return (
            (use_term and self.same_term)
            or self.initials
            or self.shortened
            or self.spelling >= spelling_min
            or (self.meaning is not None and self.meaning >= meaning_min)
        )


def load_pairs() -> list[Pair]:
    labelled = json.loads(PAIRS.read_text(encoding="utf-8"))
    pairs = [Pair(a, b, True, "labelled") for a, b in labelled["same"]]
    pairs += [Pair(a, b, False, "labelled") for a, b in labelled["different"]]
    aliases = json.loads(TERMS.read_text(encoding="utf-8"))["aliases"]
    pairs += [Pair(short, long, True, "alias") for short, long in aliases.items()]
    names = [tag["name"] for tag in json.loads(DEMO_TAGS.read_text(encoding="utf-8"))]
    pairs += [Pair(a, b, False, "demo tags") for a, b in combinations(names, 2)]
    return pairs


def score(pairs: list[Pair], prefix: str) -> bool:
    model = embeddings.load(get_settings().embedding_model_dir)
    for pair in pairs:
        pair.same_term = term_name(pair.a).lower() == term_name(pair.b).lower()
        pair.initials = duplicates.initials_match(pair.a, pair.b)
        pair.shortened = duplicates.shortened(pair.a, pair.b)
        pair.spelling = duplicates.spelling(pair.a, pair.b)
    if model is None:
        return False
    for pair in pairs:
        a, b = model.embed([prefix + pair.a, prefix + pair.b])
        pair.meaning = float(a @ b)
    return True


def spread(values: list[float]) -> str:
    if not values:
        return "none"
    p10, median, p90 = np.percentile(values, [10, 50, 90])
    return f"median {median:.2f}, 10-90% {p10:.2f}-{p90:.2f}"


def report_signal(name: str, same: list[float], different: list[float], thresholds: list[float]) -> None:
    print(f"\n{name}")
    print(f"  same       ({len(same):3}): {spread(same)}")
    print(f"  different  ({len(different):3}): {spread(different)}")
    print("  threshold  catches  false alarms")
    for t in thresholds:
        caught = sum(v >= t for v in same)
        alarms = sum(v >= t for v in different)
        print(f"  {t:9.2f}  {caught:3}/{len(same):<3}  {alarms:3}/{len(different)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--prefix", default="", help='Text put before each tag name for the model, e.g. "Skill: ".')
    parser.add_argument("--show", type=int, default=10, help="How many wrong pairs of each kind to print.")
    args = parser.parse_args()

    pairs = load_pairs()
    has_model = score(pairs, args.prefix)
    same = [p for p in pairs if p.same]
    different = [p for p in pairs if not p.same]
    print(f"{len(same)} pairs that are the same, {len(different)} that are not. Model: {'yes' if has_model else 'no'}")

    print("\nSame term (terms.term_name)")
    print(f"  catches {sum(p.same_term for p in same)}/{len(same)}, false alarms {sum(p.same_term for p in different)}")
    print("\nInitials")
    print(f"  catches {sum(p.initials for p in same)}/{len(same)}, false alarms {sum(p.initials for p in different)}")
    print("\nShortened")
    print(f"  catches {sum(p.shortened for p in same)}/{len(same)}, false alarms {sum(p.shortened for p in different)}")
    print("  " + ", ".join(f"{p.a} ~ {p.b}" for p in different if p.shortened))
    report_signal(
        "Spelling", [p.spelling for p in same], [p.spelling for p in different], [0.7, 0.75, 0.8, 0.85, 0.9]
    )
    if has_model:
        report_signal(
            f"Meaning (model cosine{', prefix ' + repr(args.prefix) if args.prefix else ''})",
            [p.meaning for p in same],
            [p.meaning for p in different],
            [0.75, 0.8, 0.82, 0.84, 0.86, 0.88, 0.9],
        )

    spelling_min, meaning_min = duplicates.SPELLING_MIN, duplicates.MEANING_MIN
    caught = [p for p in same if p.listed(spelling_min, meaning_min)]
    alarms = [p for p in different if p.listed(spelling_min, meaning_min)]
    unlisted_aliases = [p for p in same if p.source == "alias"]
    found_aliases = [p for p in unlisted_aliases if p.listed(spelling_min, meaning_min, use_term=False)]
    print(f"\nAll signals at SPELLING_MIN {spelling_min}, MEANING_MIN {meaning_min}:")
    print(f"  catches {len(caught)}/{len(same)}, false alarms {len(alarms)}/{len(different)}")
    print(f"  aliases found without terms.json: {len(found_aliases)}/{len(unlisted_aliases)}")

    def line(p: Pair) -> str:
        meaning = "-" if p.meaning is None else f"{p.meaning:.2f}"
        return f"    {p.a} ~ {p.b}: spelling {p.spelling:.2f}, meaning {meaning}  ({p.source})"

    missed = sorted((p for p in same if p not in caught), key=lambda p: -(p.meaning or p.spelling))
    print(f"\n  Missed ({len(missed)}):")
    print("\n".join(line(p) for p in missed[: args.show]) or "    none")
    print(f"\n  False alarms ({len(alarms)}):")
    print("\n".join(line(p) for p in alarms[: args.show]) or "    none")


if __name__ == "__main__":
    main()
