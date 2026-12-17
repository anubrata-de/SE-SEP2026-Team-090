"""The local text model (embeddings.py) and the text it reads (texts.py)."""

import hashlib
import pathlib

import numpy as np
import pytest

from app.modules.discovery import embeddings
from app.modules.discovery.texts import FULL_SUMMARY_WORDS, TEXT_SHARE_MAX, mentor_text, student_text, text_share
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

ROOT = pathlib.Path(__file__).resolve().parents[3]
MODEL_DIR = ROOT / "backend" / "models" / "bge-small-en-v1.5"
needs_model = pytest.mark.skipif(embeddings.load(str(MODEL_DIR)) is None, reason="the text model isn't downloaded")


def test_the_frontend_mock_has_the_same_coach_words() -> None:
    backend = ROOT / "backend" / "app" / "modules" / "requests" / "coach.json"
    assert (ROOT / "frontend" / "src" / "mocks" / "coach.json").read_text() == backend.read_text()


def test_without_the_model_files_there_is_no_model(tmp_path: pathlib.Path) -> None:
    assert embeddings.load(str(tmp_path)) is None


def _cached_model(monkeypatch: pytest.MonkeyPatch, size: int) -> tuple[embeddings.TextModel, list[str]]:
    """A TextModel without the model files: each text becomes a vector of its length. Records what was run."""
    monkeypatch.setattr(embeddings, "_CACHE_SIZE", size)
    model = object.__new__(embeddings.TextModel)
    model._cache = embeddings.OrderedDict()
    model._lock = embeddings.threading.Lock()
    ran: list[str] = []

    def run(texts: list[str]) -> list[np.ndarray]:
        ran.extend(texts)
        return [np.full(384, len(text), np.float32) for text in texts]

    monkeypatch.setattr(model, "_run", run)
    return model, ran


def test_the_cache_never_drops_a_text_the_same_call_needs(monkeypatch: pytest.MonkeyPatch) -> None:
    model, ran = _cached_model(monkeypatch, size=2)
    model.embed(["a", "bb"])
    rows = model.embed(["new draft", "a"])  # "a" is the oldest, and adding the draft makes room.
    assert [row[0] for row in rows] == [9, 1]
    assert ran == ["a", "bb", "new draft"]  # "a" came from the cache.
    assert list(model._cache) == ["a", "new draft"]

    rows = model.embed(["x", "yy", "zzz", "x"])  # More texts than the cache holds, one twice.
    assert [row[0] for row in rows] == [1, 2, 3, 1]
    assert len(model._cache) == 2
    assert model.embed([]).shape == (0, 384)


def test_closeness_maps_the_models_band_onto_0_to_1() -> None:
    assert embeddings.closeness(embeddings.UNRELATED - 0.1) == 0
    assert embeddings.closeness(embeddings.SAME_TOPIC + 0.1) == 1
    assert embeddings.closeness((embeddings.UNRELATED + embeddings.SAME_TOPIC) / 2) == pytest.approx(0.5)


def test_a_download_that_doesnt_match_its_hash_keeps_nothing(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_fetch(_url: str, target: pathlib.Path) -> None:
        pathlib.Path(target).write_bytes(b"not the model")

    monkeypatch.setattr(embeddings.urllib.request, "urlretrieve", fake_fetch)
    with pytest.raises(SystemExit, match="SHA-256"):
        embeddings.download(tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_files_already_present_with_the_right_hash_arent_fetched_again(tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> None:
    content = {name: name.encode() for name in embeddings.FILES}
    monkeypatch.setattr(embeddings, "FILES", {name: hashlib.sha256(data).hexdigest() for name, data in content.items()})
    for name, data in content.items():
        (tmp_path / pathlib.Path(name).name).write_bytes(data)
    monkeypatch.setattr(embeddings.urllib.request, "urlretrieve", lambda *_: pytest.fail("fetched again"))
    embeddings.download(tmp_path)


@needs_model
def test_the_same_text_always_gets_the_same_vector() -> None:
    model = embeddings.load(str(MODEL_DIR))
    assert model is not None
    alone = model.embed(["Quant developer at a trading firm."])[0]
    model._cache.clear()
    with_others = model.embed(["A much longer text about statistics, research and universities abroad.", "Quant developer at a trading firm."])[1]
    assert np.array_equal(alone, with_others)
    assert np.linalg.norm(alone) == pytest.approx(1, abs=1e-5)


@needs_model
def test_texts_on_the_same_topic_are_closer_than_unrelated_ones() -> None:
    model = embeddings.load(str(MODEL_DIR))
    assert model is not None
    question, quant, curator = model.embed(
        ["I want to write code that buys and sells options automatically.", "Quant developer at a trading firm.", "Museum curator at a gallery."]
    )
    assert question @ quant > question @ curator


def test_a_mentors_text_has_their_role_experience_career_and_tags() -> None:
    step = type("Step", (), {"title": "Data analyst", "organisation": "Bank", "summary": "Risk dashboards."})()
    tags = [Tag(id=1, type=TagType.DOMAIN, name="Finance"), Tag(id=2, type=TagType.PATHWAY, name="Job")]
    text = mentor_text("Quant developer", "Trading firm", "Pricing models.", [step], tags)
    assert text == "Quant developer at Trading firm. Pricing models. Data analyst, Bank. Risk dashboards. Interests: Finance. Pathway: Job."
    assert student_text("", tags) == "Interests: Finance. Pathway: Job."


def test_text_counts_for_more_the_more_the_student_wrote() -> None:
    assert text_share("") == 0
    assert text_share("one two three four five") == pytest.approx(TEXT_SHARE_MAX * 5 / FULL_SUMMARY_WORDS)
    assert text_share("word " * 40) == TEXT_SHARE_MAX
