"""Talks to an OpenAI-compatible chat API, trying the fallback provider when the main one fails.

Groq, Gemini (generativelanguage.googleapis.com/v1beta/openai/), Cloudflare Workers AI
(api.cloudflare.com/client/v4/accounts/<id>/ai/v1) and AI Pipe all accept the same /chat/completions call.
Logs say which provider failed and how, never the prompt, the answer or the key.
"""

import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urlparse

import requests

from app.config import Settings

logger = logging.getLogger(__name__)

Chat = list[dict[str, str]]


class AiUnavailable(Exception):
    """No provider gave an answer: none is set up, every one is out of quota, or every one failed."""


@dataclass(frozen=True)
class Provider:
    base_url: str
    api_key: str
    model: str
    reasoning_effort: str = ""

    @property
    def name(self) -> str:
        """The provider's host, which is safe to show and log."""
        return urlparse(self.base_url).hostname or self.base_url


@dataclass(frozen=True)
class PingResult:
    name: str
    model: str
    ok: bool
    ms: int
    error: str | None


class AiClient(Protocol):
    @property
    def providers(self) -> Sequence[Provider]: ...

    def complete(self, chat: Chat, *, max_tokens: int, json: bool = False) -> str: ...

    def ping(self) -> list[PingResult]: ...


Post = Callable[..., requests.Response]


class OpenAICompatible:
    def __init__(self, providers: Sequence[Provider], timeout: float, post: Post = requests.post) -> None:
        self._providers = tuple(providers)
        self._timeout = timeout
        self._post = post

    @property
    def providers(self) -> Sequence[Provider]:
        return self._providers

    def _ask(self, provider: Provider, chat: Chat, max_tokens: int, json: bool) -> str:
        body: dict[str, Any] = {"model": provider.model, "messages": chat, "max_tokens": max_tokens, "temperature": 0.4}
        if provider.reasoning_effort:
            body["reasoning_effort"] = provider.reasoning_effort
        if json:
            body["response_format"] = {"type": "json_object"}
        response = self._post(
            f"{provider.base_url.rstrip('/')}/chat/completions",
            json=body,
            headers={"Authorization": f"Bearer {provider.api_key}"},
            timeout=self._timeout,
        )
        if response.status_code != 200:
            raise AiUnavailable(f"HTTP {response.status_code}")
        try:
            content = response.json()["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise AiUnavailable("unexpected response") from exc
        if not isinstance(content, str) or not content.strip():
            raise AiUnavailable("empty answer")
        return content.strip()

    def complete(self, chat: Chat, *, max_tokens: int, json: bool = False) -> str:
        """The first provider's answer, or the next one's when it fails."""
        for provider in self._providers:
            try:
                return self._ask(provider, chat, max_tokens, json)
            except (AiUnavailable, requests.RequestException) as exc:
                logger.warning("AI provider %s failed: %s", provider.name, _reason(exc))
        raise AiUnavailable("no provider answered")

    def ping(self) -> list[PingResult]:
        """Asks each provider for a one-word answer, for the admin's connection test. Not counted as usage."""
        results = []
        for provider in self._providers:
            started = time.monotonic()
            error = None
            try:
                self._ask(provider, [{"role": "user", "content": "Reply with the single word OK."}], 300, False)
            except (AiUnavailable, requests.RequestException) as exc:
                error = _reason(exc)
            ms = int((time.monotonic() - started) * 1000)
            results.append(PingResult(provider.name, provider.model, error is None, ms, error))
        return results


def _reason(exc: Exception) -> str:
    if isinstance(exc, requests.Timeout):
        return "timed out"
    if isinstance(exc, requests.RequestException):
        return "couldn't connect"
    return str(exc)


def providers_from(settings: Settings) -> list[Provider]:
    """The main provider, then the fallback; each only when its address, key and model are all set."""
    configured = [
        Provider(settings.ai_base_url, settings.ai_api_key, settings.ai_model, settings.ai_reasoning_effort),
        Provider(
            settings.ai_fallback_base_url,
            settings.ai_fallback_api_key,
            settings.ai_fallback_model,
            settings.ai_fallback_reasoning_effort,
        ),
    ]
    return [provider for provider in configured if provider.base_url and provider.api_key and provider.model]


def build_ai_client(settings: Settings) -> AiClient:
    return OpenAICompatible(providers_from(settings), settings.ai_timeout_seconds)
