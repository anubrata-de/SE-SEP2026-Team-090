"""Compares ways of ranking mentors for a student, on the mock data.

Two tests, both ranking all mock mentors and checking where the right ones land (tied mentors share their
average place):

1. Requests: for each mock student who sent requests, the mentors they asked.
2. Probes (scripts/matching_probes.json): a student's tags plus a summary in their own words, and the mentors
   whose role or experience clearly fits. This is the case text matching is for. The probes were written by
   hand with the mentor list in view, so treat the result as a sanity check, not a benchmark.
3. The same probes reworded so they share no content words with the right mentors' text. Plain word overlap
   (TF-IDF, shown as a baseline) can't solve these, so this is the test of matching by meaning.

Run from backend/ (needs the text model: python -m app.modules.discovery.embeddings download):

    python scripts/compare_matching.py [--mock-data mock_data] [--weights 0.5,0.7,0.9] [--show 3]
"""

import argparse
import json
import pathlib
import sys
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from math import comb
from types import SimpleNamespace

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from app.config import get_settings  # noqa: E402
from app.modules.discovery import embeddings, semantics  # noqa: E402
from app.modules.discovery.constants import MATCH_WEIGHTS  # noqa: E402
from app.modules.discovery.texts import mentor_text, student_text, text_share  # noqa: E402
from app.modules.tags.constants import TagType  # noqa: E402
from app.modules.tags.models import Tag  # noqa: E402

PROBES = pathlib.Path(__file__).with_name("matching_probes.json")


@dataclass
class Case:
    label: str
    summary: str
    tags: list[Tag]
    text: str
    wanted: set[int]


@dataclass
class Mentor:
    id: int
    name: str
    role: str
    tags: list[Tag]
    text: str


Scorer = Callable[[Case, Mentor], float]


def _read(directory: pathlib.Path, name: str) -> list[dict[str, str]]:
    return json.loads((directory / f"{name}.json").read_text(encoding="utf-8"))


def _none(value: str) -> str | None:
    return None if value == "None" else value


def load(directory: pathlib.Path) -> tuple[list[Mentor], list[Case], list[Case], list[Case]]:
    tags = {row["id"]: Tag(id=int(row["id"]), name=row["name"], type=TagType(row["type"])) for row in _read(directory, "tags")}
    by_name = {tag.name: tag for tag in tags.values()}
    tags_of: defaultdict[int, list[Tag]] = defaultdict(list)
    for row in _read(directory, "profile_tags"):
        tags_of[int(row["user_id"])].append(tags[row["tag_id"]])
    names = {int(row["id"]): row["name"] for row in _read(directory, "users")}
    careers: defaultdict[int, list[SimpleNamespace]] = defaultdict(list)
    for row in _read(directory, "career_steps"):
        careers[int(row["user_id"])].append(SimpleNamespace(**{key: _none(value) for key, value in row.items()}))

    mentors = [
        Mentor(
            id=(m := int(row["user_id"])),
            name=names[m],
            role=row["current_role"],
            tags=tags_of[m],
            text=mentor_text(row["current_role"], row["organisation"], row["experience"], careers[m], tags_of[m]),
        )
        for row in _read(directory, "mentor_profiles")
    ]
    asked: defaultdict[int, set[int]] = defaultdict(set)
    for row in _read(directory, "mentoring_requests"):
        asked[int(row["student_id"])].add(int(row["mentor_id"]))
    summaries = {int(row["user_id"]): row["summary"] for row in _read(directory, "student_profiles")}
    requests = [Case(names[s], summaries[s], tags_of[s], student_text(summaries[s], tags_of[s]), wanted) for s, wanted in asked.items()]

    ids = {mentor.name: mentor.id for mentor in mentors}
    probes, paraphrases = [], []
    for probe in json.loads(PROBES.read_text(encoding="utf-8")):
        probe_tags = [by_name[name] for name in probe["tags"]]
        wanted = {ids[name] for name in probe["fits"]}
        probes.append(Case(probe["summary"], probe["summary"], probe_tags, student_text(probe["summary"], probe_tags), wanted))
        paraphrases.append(Case(probe["paraphrase"], probe["paraphrase"], probe_tags, student_text(probe["paraphrase"], probe_tags), wanted))
    return mentors, requests, probes, paraphrases


def methods(model: embeddings.TextModel, mentors: list[Mentor], cases: list[Case], weights: list[float]) -> dict[str, Scorer]:
    vectors = dict(zip([m.text for m in mentors] + [c.text for c in cases], model.embed([m.text for m in mentors] + [c.text for c in cases]), strict=True))

    def old_overlap(case: Case, mentor: Mentor) -> float:
        shared = {t.id for t in case.tags} & {t.id for t in mentor.tags}
        return sum(MATCH_WEIGHTS[t.type] for t in case.tags if t.id in shared)

    def cosine(case: Case, mentor: Mentor) -> float:
        return semantics.similarity(case.tags, mentor.tags, mentor.role).rank ** 0.5

    def text(case: Case, mentor: Mentor) -> float:
        return float(embeddings.closeness(float(vectors[case.text] @ vectors[mentor.text])))

    def mix(cosine_share: float) -> Scorer:
        return lambda case, mentor: cosine_share * cosine(case, mentor) + (1 - cosine_share) * text(case, mentor)

    words = _tfidf([m.text for m in mentors] + [c.text for c in cases])

    def overlap(case: Case, mentor: Mentor) -> float:
        return float(words[case.text] @ words[mentor.text])

    found: dict[str, Scorer] = {
        "Shared tags only (old count)": old_overlap,
        "Weighted cosine (now)": cosine,
        "Word overlap (TF-IDF)": overlap,
        "Embeddings only": text,
    }
    for share in weights:
        found[f"Mix: {share:.0%} cosine + {1 - share:.0%} text"] = mix(share)

    def adaptive(case: Case, mentor: Mentor) -> float:
        return mix(1 - text_share(case.summary))(case, mentor)

    found["Adaptive (text share by summary)"] = adaptive
    return found


_STOP = set("a an and are as at for from how i i'd i'm in into is it me my of on or so that the this to want what with work".split())


def _tfidf(texts: list[str]) -> dict[str, np.ndarray]:
    """Plain word overlap, as a baseline: does the model do better than shared words would?"""
    import re

    docs = {text: [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP] for text in dict.fromkeys(texts)}
    vocabulary = sorted({w for words in docs.values() for w in words})
    index = {w: i for i, w in enumerate(vocabulary)}
    counts = np.zeros((len(docs), len(vocabulary)))
    for row, words in enumerate(docs.values()):
        for w in words:
            counts[row, index[w]] += 1
    idf = np.log((1 + len(docs)) / (1 + (counts > 0).sum(axis=0))) + 1
    weighted = counts * idf
    weighted /= np.maximum(np.linalg.norm(weighted, axis=1, keepdims=True), 1e-12)
    return dict(zip(docs, weighted, strict=True))


def _average_place(scores: np.ndarray, index: int) -> float:
    return int((scores > scores[index]).sum()) + (int((scores == scores[index]).sum()) + 1) / 2


def evaluate(title: str, cases: list[Case], mentors: list[Mentor], scorers: dict[str, Scorer]) -> None:
    rng = np.random.default_rng(0)
    print(f"\n{title}: {len(cases)} students, {len(mentors)} mentors to rank")
    print(f"{'Method':<36} {'Hit@3':>6} {'95% interval':>13} {'MRR':>6} {'Mean best place':>16}")
    for name, score in scorers.items():
        rows = []
        for case in cases:
            scores = np.array([score(case, mentor) for mentor in mentors])
            best = min(_average_place(scores, i) for i, mentor in enumerate(mentors) if mentor.id in case.wanted)
            rows.append((best <= 3, 1 / best, best))
        result = np.array(rows, float)
        samples = [result[rng.integers(0, len(result), len(result))][:, 0].mean() for _ in range(2000)]
        interval = f"{np.percentile(samples, 2.5):.0%} to {np.percentile(samples, 97.5):.0%}"
        print(f"{name:<36} {result[:, 0].mean():>6.0%} {interval:>13} {result[:, 1].mean():>6.2f} {result[:, 2].mean():>16.1f}")
    chance = np.mean([1 - comb(len(mentors) - len(c.wanted), 3) / comb(len(mentors), 3) for c in cases])
    print(f"{'Random order':<36} {chance:>6.0%}")


def show(cases: list[Case], mentors: list[Mentor], scorers: dict[str, Scorer], names: list[str], count: int) -> None:
    print("\nTop 3 (* = a right answer):")
    for case in cases[:count]:
        print(f"\n{case.label}")
        for name in names:
            top = sorted(mentors, key=lambda m: (-scorers[name](case, m), m.name))[:3]
            print(f"  {name:<28} " + ", ".join(f"{'*' if m.id in case.wanted else ''}{m.name} ({m.role})" for m in top))


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--mock-data", default="mock_data")
    parser.add_argument("--weights", default="0.5,0.7,0.9", help="Shares of the weighted cosine to try in the mix")
    parser.add_argument("--show", type=int, default=3, help="Probes to show the top 3 for")
    args = parser.parse_args()

    model = embeddings.load(get_settings().embedding_model_dir)
    if model is None:
        raise SystemExit("No text model: run python -m app.modules.discovery.embeddings download")
    mentors, requests, probes, paraphrases = load(pathlib.Path(args.mock_data))
    scorers = methods(model, mentors, requests + probes + paraphrases, [float(w) for w in args.weights.split(",")])
    with_summary = sum(1 for case in requests if case.summary.strip())
    evaluate(f"1. Mock requests ({with_summary} of {len(requests)} students wrote a summary)", requests, mentors, scorers)
    evaluate("2. Probes: tags plus a summary in the student's own words", probes, mentors, scorers)
    evaluate("3. The same probes reworded, sharing no content words with the right mentors' text", paraphrases, mentors, scorers)
    show(paraphrases, mentors, scorers, ["Weighted cosine (now)", "Embeddings only", "Mix: 70% cosine + 30% text"], args.show)


if __name__ == "__main__":
    main()
