"""Bounded HTTP API probe using Playwright's APIRequestContext.

Use against a backend you own or have permission to test. This is not a sustained
load test; use a small request count first and avoid production without approval.
"""
from __future__ import annotations

import argparse
import asyncio
import math
import statistics
import time
from dataclasses import dataclass

from playwright.async_api import async_playwright


@dataclass
class Sample:
    elapsed_ms: float
    status: int | None
    error: str | None = None


def percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return math.nan
    index = min(len(ordered) - 1, math.ceil((pct / 100) * len(ordered)) - 1)
    return ordered[index]


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True, help="Backend origin, e.g. http://127.0.0.1:8000")
    parser.add_argument("--path", default="/api/v1/health", help="GET path under /api/v1")
    parser.add_argument("--expected-status", type=int, default=200)
    parser.add_argument("--requests", type=int, default=100)
    parser.add_argument("--concurrency", type=int, default=10)
    parser.add_argument("--timeout-ms", type=int, default=5000)
    args = parser.parse_args()

    if not args.path.startswith("/api/v1/") or "://" in args.path:
        parser.error("--path must be a relative path under /api/v1/")
    if not 100 <= args.expected_status <= 599:
        parser.error("--expected-status must be an HTTP status")
    if not 1 <= args.requests <= 5000:
        parser.error("--requests must be between 1 and 5000")
    if not 1 <= args.concurrency <= 25:
        parser.error("--concurrency must be between 1 and 25")
    if not 100 <= args.timeout_ms <= 30000:
        parser.error("--timeout-ms must be between 100 and 30000")

    url = args.base_url.rstrip("/") + args.path
    samples: list[Sample] = []
    semaphore = asyncio.Semaphore(args.concurrency)

    async with async_playwright() as playwright:
        request = await playwright.request.new_context(timeout=args.timeout_ms)
        started = time.perf_counter()

        async def hit() -> None:
            async with semaphore:
                began = time.perf_counter()
                try:
                    response = await request.get(url)
                    samples.append(Sample((time.perf_counter() - began) * 1000, response.status))
                except Exception as exc:
                    samples.append(Sample((time.perf_counter() - began) * 1000, None, str(exc)))

        await asyncio.gather(*(hit() for _ in range(args.requests)))
        duration = time.perf_counter() - started
        await request.dispose()

    latencies = [sample.elapsed_ms for sample in samples]
    successes = sum(sample.status == args.expected_status for sample in samples)
    failures = len(samples) - successes
    print(f"Target: GET {url} (expected HTTP {args.expected_status})")
    print(f"Requests: {len(samples)} | concurrency: {args.concurrency} | duration: {duration:.2f}s")
    print(f"Expected status: {successes} | unexpected/transport failures: {failures}")
    print(f"Throughput: {len(samples) / duration:.1f} requests/s")
    print(
        "Latency ms: "
        f"min={min(latencies):.1f} mean={statistics.mean(latencies):.1f} "
        f"p50={percentile(latencies, 50):.1f} p95={percentile(latencies, 95):.1f} "
        f"p99={percentile(latencies, 99):.1f} max={max(latencies):.1f}"
    )
    for sample in samples:
        if sample.error:
            print(f"Transport error: {sample.error}")
            break
        if sample.status != args.expected_status:
            print(f"Unexpected HTTP status: {sample.status}")
            break
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
