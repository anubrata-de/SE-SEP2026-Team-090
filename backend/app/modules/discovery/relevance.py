"""Ranking a keyword search by cosine similarity (TF-IDF), so the mentors who share the most, and the rarest, of
the searched words come first.

Each mentor is a document: name, role and organisation, experience, career path and tag names. The role and the
tags count twice, because they say most about what a mentor does. A searched word matches a document word that
contains it ("analyst" matches "analysts"), the same rule the database filter uses. Words that most mentors share
("data", "the") weigh less than rare ones (inverse document frequency), and long profiles don't win just by being
long (the vectors are normalised). The score is the cosine of the angle between the search and the profile, from
0 to 1, shown to people as a percentage. frontend/src/mocks/relevance.ts does the same in the mock.
"""

import math
import re
from collections import Counter
from collections.abc import Mapping, Sequence

_WORD = re.compile(r"[a-z0-9+#]+")
# Too common to say anything about a mentor; never part of a search's score.
STOP_WORDS = frozenset(
    "a an and are as at be by for from has have i in is it me my of on or our the to was we with you your".split()
)


def words(text: str) -> list[str]:
    return [word for word in _WORD.findall(text.lower()) if word not in STOP_WORDS]


def query_terms(query: str) -> list[str]:
    """The searched words, each once, in order."""
    return list(dict.fromkeys(words(query)))


def document(name: str, role: str, organisation: str, experience: str, career: Sequence[str], tags: Sequence[str]) -> list[str]:
    """A mentor's words. The role and the tags count twice."""
    weighted = [role, role, " ".join(tags), " ".join(tags)]
    return words(" ".join([name, organisation, experience, *career, *weighted]))


def _containing(term: str, doc: Sequence[str]) -> int:
    """How many of the document's words contain the term."""
    return sum(1 for word in doc if term in word)


def cosine_scores(query: str, documents: Mapping[int, Sequence[str]]) -> dict[int, float]:
    """cos(θ) between the query and each document, as TF-IDF vectors over these documents: from 0 to 1.

    tf-idf(w, d) = (1 + ln tf) × idf(w), with idf(w) = ln((1 + N) / (1 + df(w))) + 1 over the N documents. A searched
    term stands for every word of the document that contains it. cos(θ) = q·d / (|q| |d|).
    """
    terms = query_terms(query)
    if not terms or not documents:
        return {key: 0.0 for key in documents}
    total = len(documents)

    def idf(df: int) -> float:
        return math.log((1 + total) / (1 + df)) + 1

    vocabulary: Counter[str] = Counter()
    for doc in documents.values():
        vocabulary.update(set(doc))
    term_df = {term: sum(1 for doc in documents.values() if _containing(term, doc)) for term in terms}
    query_weight = {term: idf(term_df[term]) for term in terms}
    query_norm = math.sqrt(sum(weight**2 for weight in query_weight.values()))
    scores = {}
    for key, doc in documents.items():
        tf = Counter(doc)
        doc_norm = math.sqrt(sum(((1 + math.log(n)) * idf(vocabulary[word])) ** 2 for word, n in tf.items()))
        dot = 0.0
        for term in terms:
            found = _containing(term, doc)
            if found:
                dot += query_weight[term] * (1 + math.log(found)) * query_weight[term]
        scores[key] = min(1.0, dot / (query_norm * doc_norm)) if doc_norm else 0.0
    return scores


def as_percent(score: float) -> int:
    return round(score * 100)
