"""Small, bounded API smoke/load probe using Playwright's APIRequestContext.

This is an HTTP API load probe, not browser-rendering performance testing.
Run only against a backend you own or have permission to test.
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
    parser.add_argument("--requests", type=int, default=100)
    parser.add_argument("--concurrency", type=int, default=10)
    parser.add_argument("--timeout-ms", type=int, default=5000)
    args = parser.parse_args()

    if not 1 <= args.requests <= 5000:
        parser.error("--requests must be between 1 and 5000")
    if not 1 <= args.concurrency <= 25:
        parser.error("--concurrency must be between 1 and 25")
    if args.timeout_ms < 100 or args.timeout_ms > 30000:
        parser.error("--timeout-ms must be between 100 and 30000")

    url = args.base_url.rstrip("/") + "/api/v1/health"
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
                except Exception as exc:  # Report transport/timeouts as failed samples.
                    samples.append(Sample((time.perf_counter() - began) * 1000, None, str(exc)))

        await asyncio.gather(*(hit() for _ in range(args.requests)))
        duration = time.perf_counter() - started
        await request.dispose()

    latencies = [sample.elapsed_ms for sample in samples]
    successes = sum(sample.status == 200 for sample in samples)
    failures = len(samples) - successes
    error_rate = failures / len(samples) * 100
    rps = len(samples) / duration if duration else 0

    print(f"Target: {url}")
    print(f"Requests: {len(samples)} | concurrency: {args.concurrency} | duration: {duration:.2f}s")
    print(f"HTTP 200: {successes} | failures/non-200: {failures} ({error_rate:.1f}%)")
    print(f"Throughput: {rps:.1f} requests/s")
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
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
