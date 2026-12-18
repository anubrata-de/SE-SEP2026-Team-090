"""Run the API with `python -m app` from backend/, on the PORT set in .env (default 8000)."""

import uvicorn

from app.config import get_settings


def main() -> None:
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=settings.port,
        reload=settings.app_env == "development",
        # The app ends its notification streams when told to stop. This is the limit for anything else still open.
        timeout_graceful_shutdown=2,
    )


if __name__ == "__main__":
    main()
