"""Fetch and cache public Deadlock API responses for offline builds."""

import gzip
import hashlib
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zlib import error as CompressionError


API_ROOT = "https://api.deadlock-api.com/v1"
CACHE = Path(__file__).resolve().parents[1] / "data" / "http"
ASSET_CACHE_SECONDS = 86400
RETRYABLE_HTTP_CODES = {429, 500, 502, 503, 504}
MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024
MAX_JSON_BYTES = 32 * 1024 * 1024


def read_rows(stream, compressed):
    """Bound both the network or cache input and the inflated JSON."""
    body = stream.read(MAX_DOWNLOAD_BYTES + 1)
    if len(body) > MAX_DOWNLOAD_BYTES:
        raise ValueError("Deadlock API response exceeded the download limit")
    if compressed:
        try:
            with gzip.GzipFile(fileobj=BytesIO(body)) as archive:
                body = archive.read(MAX_JSON_BYTES + 1)
        except (OSError, EOFError, CompressionError) as exc:
            raise ValueError("Deadlock API returned invalid gzip data") from exc
    if len(body) > MAX_JSON_BYTES:
        raise ValueError("Deadlock API response exceeded the decoded size limit")
    rows = json.loads(body)
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise ValueError("Deadlock API response must be a list of objects")
    return body, rows


def fetch(path, **parameters):
    url = f"{API_ROOT}/{path}?{urlencode(parameters)}"
    key = hashlib.sha256(url.encode()).hexdigest()
    cached = CACHE / f"{key}.json.gz"
    # Historical queries name their date range. Undated asset catalogs expire.
    if cached.is_file() and (not path.startswith("assets/") or time.time() - cached.stat().st_mtime < ASSET_CACHE_SECONDS):
        try:
            with cached.open("rb") as stream:
                return read_rows(stream, compressed=True)[1]
        except (OSError, ValueError):
            # A damaged cache entry can be replaced by a successful response.
            pass

    request = Request(url, headers={
        "User-Agent": "ItemBuddy/0.2 (local Deadlock mod)",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    })
    for attempt in range(3):
        try:
            with urlopen(request, timeout=45) as response:
                body, data = read_rows(response, compressed=response.headers.get("Content-Encoding") == "gzip")
                CACHE.mkdir(parents=True, exist_ok=True)
                # Independent refreshes can request the same URL. Give each
                # writer a private staging path before replacing the cache.
                with TemporaryDirectory(dir=CACHE) as working:
                    staged = Path(working) / cached.name
                    with gzip.open(staged, "wb") as stream:
                        stream.write(body)
                    staged.replace(cached)
                return data
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in RETRYABLE_HTTP_CODES:
                raise
            if attempt == 2:
                raise
            retry = error.headers.get("Retry-After", "") if isinstance(error, HTTPError) else ""
            time.sleep(min(float(retry), 30) if retry.isdecimal() else 2 ** attempt)
