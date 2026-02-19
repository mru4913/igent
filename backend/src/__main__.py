"""Entry-point for ``python -m src``."""

from src.config.settings import Settings
from src.gateway.server import run_server
from src.utils.logger import setup_logging


def main() -> None:
    """Bootstrap and run the Igent backend."""
    settings = Settings()
    setup_logging(settings)
    run_server(settings)


if __name__ == "__main__":
    main()
