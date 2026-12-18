"""Bounded browser navigation probe for a local/staging frontend preview.

This measures document navigation only, not API/database throughput or real-user
Core Web Vitals. Start small and never point it at production without approval.
"""
import argparse
import asyncio
import statistics
import time

from playwright.async_api import async_playwright


def percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round((len(ordered) - 1) * fraction)))
    return ordered[index]


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True, help="Frontend preview origin")
    parser.add_argument("--requests", type=int, default=30)
    parser.add_argument("--concurrency", type=int, default=5)
    parser.add_argument("--timeout-ms", type=int, default=10000)
    args = parser.parse_args()
    if not 1 <= args.requests <= 500 or not 1 <= args.concurrency <= 10:
        parser.error("--requests must be 1..500 and --concurrency 1..10")
    if not 1000 <= args.timeout_ms <= 60000:
        parser.error("--timeout-ms must be 1000..60000")

    semaphore = asyncio.Semaphore(args.concurrency)
    latencies: list[float] = []
    failures: list[str] = []
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch()
        async def visit(index: int) -> None:
            async with semaphore:
                page = await browser.new_page()
                page.set_default_navigation_timeout(args.timeout_ms)
                started = time.perf_counter()
                try:
                    response = await page.goto(args.base_url, wait_until="domcontentloaded")
                    elapsed = (time.perf_counter() - started) * 1000
                    if response is None or response.status != 200:
                        failures.append(f"request {index}: HTTP {response.status if response else 'no response'}")
                    else:
                        latencies.append(elapsed)
                except Exception as exc:  # report per-request browser/network failures
                    failures.append(f"request {index}: {type(exc).__name__}: {exc}")
                finally:
                    await page.close()
        started_all = time.perf_counter()
        await asyncio.gather(*(visit(i + 1) for i in range(args.requests)))
        elapsed_all = time.perf_counter() - started_all
        await browser.close()

    print(f"requests={args.requests} successful={len(latencies)} failed={len(failures)}")
    if latencies:
        print(f"throughput={args.requests / elapsed_all:.2f} navigations/s")
        print(
            "latency_ms "
            f"min={min(latencies):.1f} mean={statistics.mean(latencies):.1f} "
            f"p50={percentile(latencies, .50):.1f} p95={percentile(latencies, .95):.1f} "
            f"p99={percentile(latencies, .99):.1f} max={max(latencies):.1f}"
        )
    for failure in failures[:20]:
        print(f"FAIL: {failure}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
