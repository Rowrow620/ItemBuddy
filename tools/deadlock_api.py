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
SHORT_CACHE_SECONDS = 3600
RETRYABLE_HTTP_CODES = {429, 500, 502, 503, 504}
MAX_RETRIES = 5
MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024
MAX_JSON_BYTES = 32 * 1024 * 1024


def read_json_bytes(stream, compressed):
    """Bound both the network or cache input and the inflated JSON payload."""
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
    return body, json.loads(body)


def read_rows(stream, compressed):
    """Validate a JSON list-of-objects API payload."""
    body, rows = read_json_bytes(stream, compressed)
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise ValueError("Deadlock API response must be a list of objects")
    return body, rows


def read_object(stream, compressed):
    """Validate a JSON object API payload."""
    body, payload = read_json_bytes(stream, compressed)
    if not isinstance(payload, dict):
        raise ValueError("Deadlock API response must be a JSON object")
    return body, payload


def read_any(stream, compressed):
    """Read any valid JSON array or object API payload."""
    body, payload = read_json_bytes(stream, compressed)
    if not isinstance(payload, (list, dict)):
        raise ValueError("Deadlock API response must be JSON data")
    return body, payload


def parse_retry_after(error, attempt):
    """Compute bounded retry delay from Retry-After header or exponential backoff."""
    header = error.headers.get("Retry-After", "").strip() if isinstance(error, HTTPError) and error.headers else ""
    try:
        delay = float(header)
        if delay > 0:
            return min(delay, 30.0)
    except ValueError:
        pass
    return min(2 ** attempt, 30.0)


def _cache_fresh(path, cached):
    if not cached.is_file():
        return False
    if path.startswith("assets/"):
        return time.time() - cached.stat().st_mtime < ASSET_CACHE_SECONDS
    if path.startswith("patches"):
        return time.time() - cached.stat().st_mtime < SHORT_CACHE_SECONDS
    return True


def _fetch_with_reader(path, reader, **parameters):
    query = urlencode(parameters)
    url = f"{API_ROOT}/{path}?{query}" if query else f"{API_ROOT}/{path}"
    key = hashlib.sha256(url.encode()).hexdigest()
    cached = CACHE / f"{key}.json.gz"
    if _cache_fresh(path, cached):
        try:
            with cached.open("rb") as stream:
                return reader(stream, compressed=True)[1]
        except (OSError, ValueError):
            pass

    request = Request(url, headers={
        "User-Agent": "ItemBuddy/0.3 (local Deadlock mod)",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    })
    for attempt in range(MAX_RETRIES):
        try:
            with urlopen(request, timeout=45) as response:
                body, data = reader(response, compressed=response.headers.get("Content-Encoding") == "gzip")
                CACHE.mkdir(parents=True, exist_ok=True)
                # Independent refreshes can request the same URL. Give each
                # writer a private staging path before replacing the cache.
                with TemporaryDirectory(dir=CACHE) as working:
                    staged = Path(working) / cached.name
                    with gzip.open(staged, "wb") as stream:
                        stream.write(body)
                    try:
                        staged.replace(cached)
                    except PermissionError:
                        pass  # Windows refuses while another thread holds the same cache file; the data is still good.
                return data
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in RETRYABLE_HTTP_CODES:
                raise
            if attempt == MAX_RETRIES - 1:
                raise
            time.sleep(parse_retry_after(error, attempt))


def fetch(path, **parameters):
    return _fetch_with_reader(path, read_rows, **parameters)


def fetch_object(path, **parameters):
    return _fetch_with_reader(path, read_object, **parameters)


def fetch_json(path, **parameters):
    return _fetch_with_reader(path, read_any, **parameters)
