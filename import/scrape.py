"""Mirror dotpublic.org: every reachable page, its assets, and the feeds.

Usage: python3 -I tools/scrape.py OUT_DIR
Writes OUT_DIR/pages/<path>/index.html, OUT_DIR/assets/<path>, OUT_DIR/manifest.json.
"""

import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urljoin, urlparse

BASE = "https://dotpublic.org"
ASSET = re.compile(r"\.(png|jpe?g|svg|gif|webp|ico|css|js|pdf|woff2?|ttf|xml|txt|mp4|webm)$", re.I)


def fetch(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "kf-dotpublic-import/1"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.geturl(), r.headers.get("Content-Type", ""), r.read()


def norm(path):
    path = urlparse(path).path or "/"
    if not ASSET.search(path) and not path.endswith("/"):
        path += "/"
    return path


def links_in(text):
    found = re.findall(r'(?:href|src|content|poster)=["\']([^"\']+)["\']', text)
    found += [c.strip().split(" ")[0] for s in re.findall(r'srcset=["\']([^"\']+)["\']', text) for c in s.split(",")]
    found += re.findall(r'url\(["\']?([^)"\']+)["\']?\)', text)
    found += re.findall(r"<link>([^<]+)</link>", text)
    return found


def main(out):
    pages, assets, errors = {}, {}, {}
    queue = ["/", "/news/feed.xml", "/media/feed.xml", "/robots.txt", "/sitemap.xml", "/404.html"]
    seen = set()
    while queue:
        key = norm(queue.pop(0))
        if key in seen:
            continue
        seen.add(key)
        try:
            final, ctype, body = fetch(key)
        except urllib.error.HTTPError as e:
            errors[key] = e.code
            continue
        except Exception as e:  # noqa: BLE001
            errors[key] = str(e)
            continue
        time.sleep(0.1)
        rec = {"final": final, "type": ctype, "sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body)}
        if "html" in ctype and not key.endswith(".html"):
            dest = out / "pages" / key.strip("/") / "index.html"
            pages[key] = rec
        else:
            dest = out / "assets" / key.lstrip("/")
            assets[key] = rec
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)
        if any(t in ctype for t in ("html", "css", "xml", "javascript")):
            for link in links_in(body.decode("utf8", "ignore")):
                if " " in link or not link or link.startswith(("data:", "mailto:", "tel:", "#", "javascript:")):
                    continue
                u = urlparse(urljoin(BASE + key, link))
                if u.netloc in ("dotpublic.org", "www.dotpublic.org"):
                    queue.append(u.path)
    manifest = {
        "base": BASE,
        "fetched": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "pages": dict(sorted(pages.items())),
        "assets": dict(sorted(assets.items())),
        "errors": dict(sorted(errors.items())),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"{len(pages)} pages, {len(assets)} assets, {len(errors)} errors")
    for k, v in manifest["errors"].items():
        print("  ", v, k)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
