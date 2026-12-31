"""The same rule as for the app's packages: every version must have been public for a week."""

import json
import re
import subprocess
import threading
import tomllib
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

SETTINGS = Path("pyproject.toml").read_text()
NAME = "armonic-age-probe"


@pytest.fixture
def index():
    """An index with one package: version 1.0 is eight days old, and version 1.1 six."""

    def wheel(version: str, days: int) -> dict:
        day = datetime.now(UTC) - timedelta(days=days)
        name = f"{NAME.replace('-', '_')}-{version}-py3-none-any.whl"
        published = day.strftime("%Y-%m-%dT%H:%M:%SZ")
        return {
            "filename": name,
            "url": f"/{name}",
            "hashes": {"sha256": "0" * 64},
            "upload-time": published,
            "core-metadata": True,
        }

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path.endswith(".metadata"):
                version = self.path.split("-")[1]
                content = f"Metadata-Version: 2.1\nName: {NAME}\nVersion: {version}\n"
                kind = "text/plain"
            else:
                files = [wheel("1.0", 8), wheel("1.1", 6)]
                about = {"meta": {"api-version": "1.1"}, "name": NAME, "files": files}
                content = json.dumps(about | {"versions": ["1.0", "1.1"]})
                kind = "application/vnd.pypi.simple.v1+json"
            self.send_response(200)
            self.send_header("content-type", kind)
            self.send_header("content-length", str(len(content)))
            self.end_headers()
            self.wfile.write(content.encode())

        def log_message(self, format, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/simple"
    server.shutdown()


@pytest.fixture
def uv(tmp_path, index):
    """Runs uv in an empty project that has Armonic's own rule about the age of packages."""
    [rule] = re.findall(r"^exclude-newer = .*$", SETTINGS, re.MULTILINE)

    def run(package: str, *command: str, rule: str = rule):
        (tmp_path / "pyproject.toml").write_text(
            f'[project]\nname = "probe"\nversion = "0"\nrequires-python = ">=3.12"\n'
            f'dependencies = ["{package}"]\n[tool.uv]\npackage = false\n{rule}\n'
            f'[[tool.uv.index]]\nurl = "{index}"\ndefault = true\n'
        )
        return subprocess.run(
            ["uv", "--no-cache", *command], cwd=tmp_path, capture_output=True, text=True
        )

    return run


def test_a_version_from_six_days_ago_cannot_be_added(uv):
    result = uv(f"{NAME}==1.1", "lock")
    assert result.returncode != 0
    assert NAME in result.stderr
    assert uv(f"{NAME}==1.0", "lock").returncode == 0


def test_a_lock_file_that_already_contains_it_is_refused(uv):
    assert uv(f"{NAME}==1.1", "lock", rule="").returncode == 0
    result = uv(f"{NAME}==1.1", "sync", "--locked")
    assert result.returncode != 0
    assert "uv.lock" in result.stderr or "lockfile" in result.stderr


def test_every_package_has_an_exact_version():
    settings = tomllib.loads(SETTINGS)
    project = settings["project"]
    groups = [*project["optional-dependencies"].values(), *settings["dependency-groups"].values()]
    wanted = sum(groups, project["dependencies"])
    assert [name for name in wanted if not re.fullmatch(r"[\w-]+==\d+(\.\d+)+", name)] == []


def test_every_exception_from_the_rule_has_a_reason():
    exceptions = re.findall(r"^exclude-newer-package = .*$", SETTINGS, re.MULTILINE)
    assert all(re.search(r"# \S.+$", exception) for exception in exceptions)
