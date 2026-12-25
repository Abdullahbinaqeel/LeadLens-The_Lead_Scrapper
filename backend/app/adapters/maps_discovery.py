"""DiscoveryAdapter: runs maps_scraper.js (unchanged) and streams its rows.

The script is started without a shell, in a private working folder, with its settings in the
SCRAPER_CONFIG variable it already supports. It reports back through '@@TAG {json}' lines.
"""
import json
import logging
import os
import queue
import subprocess
import threading
import time
from collections import deque
from collections.abc import Callable, Iterator
from pathlib import Path

from ..config import Settings
from ..services.normalization import split_location

PROVIDER = "google_maps_scraper"
log = logging.getLogger("leadlens.discovery")
# Only what Node and Chrome need. API keys and the database URL are never passed on.
_ENV_KEYS = ("PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "TEMP", "TMP", "HOME", "USERPROFILE",
             "LOCALAPPDATA", "APPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "DISPLAY", "LANG",
             "PLAYWRIGHT_BROWSERS_PATH")


class DiscoveryError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Cancelled(Exception):
    pass


def stop_tree(proc: subprocess.Popen) -> None:
    """Stops the scraper and the Chrome window it opened, and nothing else."""
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, check=False)
    else:
        import signal
        os.killpg(proc.pid, signal.SIGKILL)
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def discover(settings: Settings, category: str, keywords: str | None, location: str, limit: int,
             workdir: Path, should_stop: Callable[[], bool]) -> Iterator[tuple[str, dict]]:
    """Yields (event, payload): ROW, PROGRESS, PHASE, FILE, plus BLOCKED while it cools down."""
    city, state, country = split_location(location)
    config = {"niche": f"{category} {keywords or ''}".strip(), "cities": [{"city": city, "state": state}],
              "country": country, "max": limit, "details": True}
    env = {k: v for k, v in os.environ.items() if k.upper() in _ENV_KEYS}
    env["SCRAPER_CONFIG"] = json.dumps(config)
    workdir.mkdir(parents=True, exist_ok=True)
    try:
        proc = subprocess.Popen(
            [settings.node_binary, str(settings.scraper_path)], cwd=workdir, env=env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
            start_new_session=os.name != "nt")
    except OSError as exc:
        raise DiscoveryError("SCRAPER_NOT_STARTED") from exc

    lines: queue.Queue[str | None] = queue.Queue()

    def pump() -> None:
        for line in proc.stdout:
            lines.put(line)
        lines.put(None)

    threading.Thread(target=pump, daemon=True).start()
    started = last_output = time.monotonic()
    no_results = False
    tail: deque[str] = deque(maxlen=12)  # for the server log only, never shown to users
    try:
        while True:
            if should_stop():
                raise Cancelled
            now = time.monotonic()
            if now - last_output > settings.discovery_idle_timeout_s or now - started > settings.discovery_max_runtime_s:
                raise DiscoveryError("DISCOVERY_TIMEOUT")
            try:
                line = lines.get(timeout=0.5)
            except queue.Empty:
                continue
            if line is None:
                break
            last_output = time.monotonic()
            line = line.strip()
            if line.startswith("@@"):
                tag, _, body = line[2:].partition(" ")
                try:
                    yield tag, json.loads(body)
                except json.JSONDecodeError:
                    continue
                continue
            tail.append(line[:300])
            if "Blocked" in line:
                yield "BLOCKED", {}
            elif "results list never appeared" in line:
                no_results = True
            elif "Cannot find module 'playwright'" in line:
                raise DiscoveryError("PLAYWRIGHT_MISSING")
        if proc.wait(timeout=30) != 0:
            log.warning("scraper stopped with code %s:\n%s", proc.returncode, "\n".join(tail))
            raise DiscoveryError("SCRAPER_FAILED")
        if no_results:
            yield "NO_RESULTS", {}
    finally:
        stop_tree(proc)
