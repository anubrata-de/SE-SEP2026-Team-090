"""How close two texts are in meaning, from a small model that runs on this server (US-10, D-19).

The model is bge-small-en-v1.5 (BAAI, MIT licence), quantized to ONNX: about 35 MB, a few milliseconds a text
on a laptop CPU, and nothing leaves the machine. `python -m app.modules.discovery.embeddings download` fetches it
into EMBEDDING_MODEL_DIR (gitignored) and checks every file's SHA-256. Without it, `load()` returns None and
matching uses tags alone, as before.
"""

import hashlib
import pathlib
import sys
import threading
import urllib.request
from collections import OrderedDict
from collections.abc import Sequence
from functools import lru_cache

import numpy as np

_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3"  # Xenova/bge-small-en-v1.5 on Hugging Face.
_SOURCE = f"https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/{_REVISION}/"
FILES = {
    "onnx/model_quantized.onnx": "6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4",
    "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
}
_MAX_TOKENS = 512  # The model's limit. Longer texts are cut, which only ever drops their end.
_CACHE_SIZE = 4096  # Texts kept embedded. A profile is embedded again only when its text changes.

# bge's cosines between unrelated texts sit around 0.45, and between texts on the same topic above 0.8.
# closeness() maps that band onto 0 to 1, so it can be mixed with the tag similarity.
UNRELATED = 0.45
SAME_TOPIC = 0.80


def _local(directory: pathlib.Path, name: str) -> pathlib.Path:
    return directory / pathlib.Path(name).name


class TextModel:
    """Embeds texts as unit vectors, so the dot product of two is their cosine."""

    def __init__(self, directory: pathlib.Path) -> None:
        # Imported here so that the app starts, and tests run, on machines without the packages.
        import onnxruntime
        from tokenizers import Tokenizer

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 2  # Leaves the other cores to the web server.
        self._session = onnxruntime.InferenceSession(
            str(_local(directory, "onnx/model_quantized.onnx")), options, providers=["CPUExecutionProvider"]
        )
        self._tokenizer = Tokenizer.from_file(str(_local(directory, "tokenizer.json")))
        self._tokenizer.enable_truncation(_MAX_TOKENS)
        self._cache: OrderedDict[str, np.ndarray] = OrderedDict()
        self._lock = threading.Lock()  # The session is shared by every request thread.

    def embed(self, texts: Sequence[str]) -> np.ndarray:
        """One row per text, in order."""
        with self._lock:
            # This call's vectors are kept apart from the cache, so making room never drops one it still needs,
            # even when it asks for more texts than the cache holds.
            found: dict[str, np.ndarray] = {}
            for text in dict.fromkeys(texts):
                if text in self._cache:
                    self._cache.move_to_end(text)
                    found[text] = self._cache[text]
            missing = [text for text in dict.fromkeys(texts) if text not in found]
            for text, vector in zip(missing, self._run(missing), strict=True):
                found[text] = self._cache[text] = vector
            while len(self._cache) > _CACHE_SIZE:
                self._cache.popitem(last=False)
            return np.stack([found[text] for text in texts]) if texts else np.zeros((0, 384), np.float32)

    def _run(self, texts: list[str]) -> list[np.ndarray]:
        # One text at a time: padding a batch to one length changes the quantized model's numbers slightly, so a
        # text's score would depend on what else happened to be embedded with it.
        return [self._one(text) for text in texts]

    def _one(self, text: str) -> np.ndarray:
        ids = np.array([self._tokenizer.encode(text).ids], dtype=np.int64)
        inputs = {"input_ids": ids, "attention_mask": np.ones_like(ids), "token_type_ids": np.zeros_like(ids)}
        first = np.asarray(self._session.run(None, inputs)[0])[0, 0]  # bge reads the text from its first token.
        return first / np.linalg.norm(first)


def closeness(cosine: float | np.ndarray) -> np.ndarray:
    """A raw cosine as 0 (unrelated) to 1 (the same topic)."""
    return np.clip((np.asarray(cosine) - UNRELATED) / (SAME_TOPIC - UNRELATED), 0.0, 1.0)


@lru_cache(maxsize=4)
def load(directory: str) -> TextModel | None:
    """The model in `directory`, or None if it hasn't been downloaded or its packages aren't installed."""
    path = pathlib.Path(directory)
    if not all(_local(path, name).is_file() for name in FILES):
        return None
    try:
        return TextModel(path)
    except ImportError:
        return None


def download(directory: pathlib.Path) -> None:
    """Fetches the model files that are missing or don't match their hash."""
    directory.mkdir(parents=True, exist_ok=True)
    for name, sha256 in FILES.items():
        target = _local(directory, name)
        if target.is_file() and _sha256(target) == sha256:
            continue
        partial = target.with_suffix(target.suffix + ".part")
        urllib.request.urlretrieve(_SOURCE + name, partial)  # noqa: S310 - a fixed https URL.
        if _sha256(partial) != sha256:
            partial.unlink()
            raise SystemExit(f"{name} doesn't match its expected SHA-256; nothing was kept")
        partial.replace(target)
        print(f"Saved {target}")


def _sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


if __name__ == "__main__":
    from app.config import get_settings

    if sys.argv[1:] != ["download"]:
        raise SystemExit("Usage: python -m app.modules.discovery.embeddings download")
    download(pathlib.Path(get_settings().embedding_model_dir))
