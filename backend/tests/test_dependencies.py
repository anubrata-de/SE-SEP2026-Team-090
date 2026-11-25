"""pyproject.toml and the requirements files list the same pinned dependencies."""

import pathlib
import tomllib

BACKEND = pathlib.Path(__file__).resolve().parent.parent


def _requirements(name: str) -> set[str]:
    lines = (BACKEND / name).read_text().splitlines()
    return {line.strip() for line in lines if line.strip() and not line.startswith(("#", "-r"))}


def test_pyproject_matches_the_requirements_files() -> None:
    project = tomllib.loads((BACKEND / "pyproject.toml").read_text())["project"]
    assert set(project["dependencies"]) == _requirements("requirements.txt")
    assert set(project["optional-dependencies"]["dev"]) == _requirements("requirements-dev.txt")
