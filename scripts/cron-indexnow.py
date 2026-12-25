#!/usr/bin/env python3
"""Daily IndexNow + Baidu URL push. Installed on the origin host as a crontab job.

Default app root: /www/wwwroot/libereal
Override with LIBEREAL_APP_ROOT or --app-root.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

ORIGIN = "https://libereal.cn"
DEFAULT_PAGES_SITEMAP_URL = "http://127.0.0.1:3000/sitemaps/pages.xml"
INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"
BAIDU_ENDPOINT = "http://data.zz.baidu.com/urls"
BING_SUBMIT_URL_BATCH_ENDPOINT = "https://ssl.bing.com/webmaster/api.svc/json/SubmitUrlbatch"
LOOKBACK_HOURS = 26
URL_LIMIT = 10_000
DEFAULT_PRODUCT_URL_LIMIT = 200
MIN_DESCRIPTION_LENGTH = 50
MIN_APPLICATIONS_LENGTH = 10
MIN_TARGET_LENGTH = 2
BAIDU_BATCH = 2000
BING_API_BATCH = 500

CORE_LANDING_PATHS = (
    "/",
    "/products",
    "/products/categories",
    "/products/categories/antibodies",
    "/products/categories/elisa-kits",
    "/products/categories/western-blot-reagents",
    "/products/categories/cell-culture-plates",
    "/products/categories/cell-culture-flasks",
    "/brands",
    "/protocols",
    "/discoveries",
    "/research/trends",
    "/scenes",
    "/open-platform",
    "/faq",
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--app-root",
        default=os.environ.get("LIBEREAL_APP_ROOT", "/www/wwwroot/libereal"),
    )
    parser.add_argument(
        "--include-pages",
        action="store_true",
        help="Include pages from pages.xml (falling back to core landing pages) in the submission batch.",
    )
    parser.add_argument(
        "--pages-sitemap-url",
        default=DEFAULT_PAGES_SITEMAP_URL,
        help="URL used to fetch pages.xml when --include-pages is enabled.",
    )
    parser.add_argument(
        "--no-write-key-file",
        action="store_true",
        help="Do not write IndexNow key files under public/ (use when served dynamically).",
    )
    parser.add_argument(
        "--product-limit",
        type=int,
        default=int(os.environ.get("INDEXNOW_PRODUCT_URL_LIMIT", str(DEFAULT_PRODUCT_URL_LIMIT))),
        help="Max recently updated Tier A product URLs to push per run (avoid Bing batch-mode throttling).",
    )
    return parser.parse_args()


def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not path.is_file():
        return env
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key] = value.strip().strip('"').strip("'")
    return env


def env_get(env: dict[str, str], key: str) -> str:
    return (env.get(key) or os.environ.get(key) or "").strip()


def hostname_only(raw: str) -> str:
    parsed = urllib.parse.urlparse(raw if "://" in raw else "https://" + raw)
    return parsed.hostname or raw.rstrip("/")


def write_key_file(path: Path, key: str) -> None:
    path.write_text(key + "\n")
    path.chmod(0o644)


def product_url(catalog_number: str, brand: str) -> str:
    return (
        f"{ORIGIN}/products/{urllib.parse.quote(catalog_number, safe='')}"
        f"?brand={urllib.parse.quote(brand, safe='')}"
    )


def list_recent_urls(db_path: str, limit: int = DEFAULT_PRODUCT_URL_LIMIT) -> list[str]:
    clamped_limit = max(0, min(int(limit), URL_LIMIT))
    if clamped_limit <= 0:
        return []
    since = (datetime.now(timezone.utc) - timedelta(hours=LOOKBACK_HOURS)).strftime(
        "%Y-%m-%dT%H:%M:%S.000Z"
    )
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        has_product_image = (
            con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ProductImage'"
            ).fetchone()
            is not None
        )
        image_clause = (
            "((p.imageUrl IS NOT NULL AND trim(p.imageUrl) != '') "
            "OR EXISTS (SELECT 1 FROM ProductImage pi WHERE pi.productId = p.id))"
            if has_product_image
            else "(p.imageUrl IS NOT NULL AND trim(p.imageUrl) != '')"
        )
        rows = con.execute(
            f"""
            SELECT p.catalogNumber, p.brand
            FROM Product p
            WHERE p.hazardous = 0
              AND p.isListed = 1
              AND p.loginOnly = 0
              AND p.deletedAt IS NULL
              AND p.catalogNumber != ''
              AND p.brand != ''
              AND p.name != ''
              AND p.updatedAt >= ?
              AND {image_clause}
              AND (
                length(trim(coalesce(p.description, ''))) >= ?
                OR length(trim(coalesce(p.applications, ''))) >= ?
                OR length(trim(coalesce(p.target, ''))) >= ?
              )
            GROUP BY p.brand, p.catalogNumber
            ORDER BY MAX(p.updatedAt) DESC
            LIMIT ?
            """,
            (
                since,
                MIN_DESCRIPTION_LENGTH,
                MIN_APPLICATIONS_LENGTH,
                MIN_TARGET_LENGTH,
                clamped_limit,
            ),
        ).fetchall()
    finally:
        con.close()
    seen: set[str] = set()
    urls: list[str] = []
    for catalog_number, brand in rows:
        if not catalog_number or not brand:
            continue
        loc = product_url(str(catalog_number), str(brand))
        if loc in seen:
            continue
        seen.add(loc)
        urls.append(loc)
    return urls


def http_json(url: str, data: dict, timeout: int = 15) -> tuple[int, str]:
    body = json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/json; charset=utf-8"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")[:200]


def http_text(url: str, payload: str, timeout: int = 30) -> tuple[int, str]:
    req = urllib.request.Request(
        url,
        data=payload.encode("utf-8"),
        method="POST",
        headers={"Content-Type": "text/plain"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")[:200]


def http_get(url: str, timeout: int = 15) -> tuple[int, str]:
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")[:200]
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")[:200]


def submit_indexnow(key: str, urls: list[str]) -> dict:
    if not key:
        return {"submitted": 0, "batches": 0, "skipped": "indexnow_unconfigured"}
    if not urls:
        return {"submitted": 0, "batches": 0}
    host = urllib.parse.urlparse(ORIGIN).hostname or "libereal.cn"
    payload = {
        "host": host,
        "key": key,
        "keyLocation": f"{ORIGIN}/{key}.txt",
        "urlList": urls,
    }
    status, text = http_json(INDEXNOW_ENDPOINT, payload)
    if status not in (200, 202):
        return {"submitted": 0, "batches": 0, "error": f"indexnow_http_{status}:{text[:200]}"}
    return {"submitted": len(urls), "batches": 1}


def submit_baidu(token: str, site: str, urls: list[str]) -> dict:
    if not token:
        return {"submitted": 0, "batches": 0, "skipped": "baidu_push_unconfigured"}
    if not urls:
        return {"submitted": 0, "batches": 0}
    submitted = 0
    batches = 0
    success = 0
    remain = None
    endpoint = (
        f"{BAIDU_ENDPOINT}?site={urllib.parse.quote(site, safe='')}"
        f"&token={urllib.parse.quote(token, safe='')}"
    )
    for offset in range(0, len(urls), BAIDU_BATCH):
        batch = urls[offset : offset + BAIDU_BATCH]
        status, text = http_text(endpoint, "\n".join(batch))
        if status != 200:
            return {
                "submitted": submitted,
                "batches": batches,
                "error": f"baidu_push_http_{status}:{text[:200]}",
            }
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError:
            return {
                "submitted": submitted,
                "batches": batches,
                "error": f"baidu_push_invalid_json:{text[:200]}",
            }
        success += int(parsed.get("success") or 0)
        if isinstance(parsed.get("remain"), int):
            remain = parsed["remain"]
        submitted += len(batch)
        batches += 1
    result = {"submitted": submitted, "batches": batches, "success": success}
    if remain is not None:
        result["remain"] = remain
    return result


def core_landing_urls() -> list[str]:
    return [f"{ORIGIN}{path}" for path in CORE_LANDING_PATHS]


def fetch_pages_sitemap_urls(sitemap_url: str = DEFAULT_PAGES_SITEMAP_URL, timeout: int = 30) -> list[str]:
    try:
        with urllib.request.urlopen(sitemap_url, timeout=timeout) as resp:
            xml_text = resp.read().decode("utf-8", "replace")
        root = ET.fromstring(xml_text)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        urls: list[str] = []
        seen: set[str] = set()
        for loc in root.findall(".//sm:loc", ns):
            url = (loc.text or "").strip()
            if not url.startswith(ORIGIN) or url in seen:
                continue
            seen.add(url)
            urls.append(url)
        if urls:
            return urls
    except Exception:
        pass
    return core_landing_urls()


def merge_unique_urls(*groups: list[str], limit: int = URL_LIMIT) -> list[str]:
    seen: set[str] = set()
    merged: list[str] = []
    for group in groups:
        for url in group:
            if not url or url in seen:
                continue
            seen.add(url)
            merged.append(url)
            if len(merged) >= limit:
                return merged
    return merged


def submit_bing_webmaster_api(api_key: str, urls: list[str]) -> dict:
    if not api_key:
        return {"submitted": 0, "batches": 0, "skipped": "bing_api_unconfigured"}
    if not urls:
        return {"submitted": 0, "batches": 0}
    endpoint = f"{BING_SUBMIT_URL_BATCH_ENDPOINT}?apikey={urllib.parse.quote(api_key, safe='')}"
    submitted = 0
    batches = 0
    for offset in range(0, len(urls), BING_API_BATCH):
        batch = urls[offset : offset + BING_API_BATCH]
        status, text = http_json(endpoint, {"siteUrl": f"{ORIGIN}/", "urlList": batch})
        if status != 200:
            return {
                "submitted": submitted,
                "batches": batches,
                "error": f"bing_api_http_{status}:{text[:200]}",
            }
        submitted += len(batch)
        batches += 1
    return {"submitted": submitted, "batches": batches}


def main() -> int:
    args = parse_args()
    app_root = Path(args.app_root)
    env = load_env(app_root / ".env")
    key = env_get(env, "INDEXNOW_KEY")
    bing_api_key = env_get(env, "BING_WEBMASTER_API_KEY")
    token = env_get(env, "BAIDU_PUSH_TOKEN")
    site = hostname_only(env_get(env, "BAIDU_PUSH_SITE") or ORIGIN)
    db_path = env_get(env, "DATABASE_PATH") or str(app_root / "prisma" / "dev.db")
    if key and not args.no_write_key_file:
        public_dir = app_root / "public"
        write_key_file(public_dir / "indexnow-key.txt", key)
        write_key_file(public_dir / f"{key}.txt", key)
    product_urls = list_recent_urls(db_path, limit=args.product_limit)
    if args.include_pages:
        page_urls = fetch_pages_sitemap_urls(args.pages_sitemap_url)
        urls = merge_unique_urls(page_urls, product_urls)
    else:
        urls = product_urls
    result = {
        "ok": True,
        "urlCount": len(urls),
        "indexNow": submit_indexnow(key, urls),
        "bingWebmasterApi": submit_bing_webmaster_api(bing_api_key, urls),
        "baiduPush": submit_baidu(token, site, urls),
        "sitemapPing": {"ok": True, "skipped": "bing_sitemap_ping_retired"},
    }
    result["ok"] = not result["indexNow"].get("error")
    json.dump(result, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
