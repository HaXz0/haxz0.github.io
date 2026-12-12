#!/usr/bin/env python3
"""Builds the site from src/ into dist/. Standard library only (Python 3.11+).

    python3 build.py            build once
    python3 build.py --serve    build, serve on http://127.0.0.1:4173 and rebuild on change
    python3 build.py --check    build and fail on broken internal links

How the output is laid out, and why:
  /assets/<hash>/...   CSS and JavaScript. The folder name is a hash of their contents, so a page
                       can only ever load the exact files it was built with.
  /fonts/<hash>/...    Fonts, hashed separately because they almost never change.
  /media/...           Images and video at stable addresses.
  /build.json          The id of this build. Every page carries the same id and checks it on load,
                       so a copy of a page left in a cache reloads itself once.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import sys
import threading
import time
import tomllib
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT = ROOT / "dist"
BUILD_TOKEN = "%BUILD%"


# --------------------------------------------------------------------------- templates
TOKEN = re.compile(r"\{\{\{\s*(.+?)\s*\}\}\}|\{\{\s*(.+?)\s*\}\}", re.S)


def lookup(path: str, stack: list):
    """Find a dotted name, innermost scope first. `this` is the current list item."""
    head, *rest = path.split(".")
    for scope in reversed(stack):
        if head == "this":
            value = scope.get("this", scope) if isinstance(scope, dict) else scope
        elif isinstance(scope, dict) and head in scope:
            value = scope[head]
        else:
            continue
        for key in rest:
            value = value.get(key) if isinstance(value, dict) else None
        return value
    return None


def render(source: str, stack: list, partials: dict) -> str:
    """A small mustache: {{name}}, {{{raw}}}, {{> partial}}, {{#each}}, {{#if}}/{{else}}, {{#unless}}."""
    out: list[str] = []
    pos = 0
    while True:
        match = TOKEN.search(source, pos)
        if not match:
            out.append(source[pos:])
            return "".join(out)
        out.append(source[pos:match.start()])
        raw, tag = match.group(1), match.group(2)
        pos = match.end()
        if raw is not None:
            value = lookup(raw, stack)
            out.append("" if value is None else str(value))
        elif tag.startswith(">"):
            name = tag[1:].strip()
            if name not in partials:
                raise SystemExit(f"template: unknown partial '{name}'")
            out.append(render(partials[name], stack, partials))
        elif tag.startswith("#"):
            kind, _, arg = tag[1:].partition(" ")
            body, otherwise, pos = _block(source, pos, kind)
            value = lookup(arg.strip(), stack)
            if kind == "each":
                items = list(value or [])
                for index, item in enumerate(items):
                    scope = dict(item) if isinstance(item, dict) else {}
                    scope.update(this=item, first=index == 0, last=index == len(items) - 1, index=index + 1)
                    out.append(render(body, stack + [scope], partials))
            elif (kind == "if") == bool(value):
                out.append(render(body, stack, partials))
            else:
                out.append(render(otherwise, stack, partials))
        else:
            value = lookup(tag, stack)
            out.append("" if value is None else html.escape(str(value), quote=True))


def _block(source: str, pos: int, kind: str):
    """Return (body, else-body, position after the closing tag) for a block opened just before pos."""
    depth, else_at, scan = 1, None, pos
    while True:
        match = TOKEN.search(source, scan)
        if not match:
            raise SystemExit(f"template: unclosed {{{{#{kind}}}}}")
        tag = (match.group(2) or "").strip()
        scan = match.end()
        if tag.startswith("#"):
            depth += 1
        elif tag.startswith("/"):
            depth -= 1
            if depth == 0:
                body = source[pos:match.start()]
                if else_at is not None:
                    return source[pos:else_at[0]], source[else_at[1]:match.start()], scan
                return body, "", scan
        elif tag == "else" and depth == 1:
            else_at = (match.start(), match.end())


# --------------------------------------------------------------------------- shortcodes
EVIDENCE = {
    "built": ("Built", "Implemented in the game or project."),
    "experimental": ("Experimental", "Exists, but unfinished or not reliable yet."),
    "planned": ("Planned", "Designed or intended. Not built."),
    "tested": ("Auto-tested", "Checked by an automated test or scenario run."),
    "played": ("Played", "Checked by a person playing it."),
    "concept": ("Concept", "An illustration or browser demo. Not the game itself."),
}

SOURCES = {
    "capture": "Game capture",
    "lab": "Capture from an automated test run",
    "build": "Capture from the Linux release build",
    "editor": "Editor render, not a headset capture",
    "recording": "Gameplay recording",
    "demo": "Browser demo, not game code",
    "concept": "Concept material",
}

ATTR = re.compile(r'([\w-]+)=(?:"([^"]*)"|(\S+))')


def attrs(text: str) -> dict:
    return {key: quoted if quoted else bare for key, quoted, bare in ATTR.findall(text or "")}


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def slug(text: str) -> str:
    text = re.sub(r"<[^>]+>|&\w+;", "", text).lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def evidence(levels: list[str]) -> str:
    marks, words = [], []
    for level in levels:
        if level not in EVIDENCE:
            raise SystemExit(f"shortcode: unknown evidence level '{level}'")
        label, _ = EVIDENCE[level]
        marks.append(f'<span class="ev-mark ev-{level}" aria-hidden="true"></span>')
        words.append(label)
    return f'<span class="ev" role="note">{"".join(marks)}<span class="ev-text">{", ".join(words)}</span></span>'


def evidence_key() -> str:
    rows = "".join(
        f'<div class="key-row"><dt><span class="ev-mark ev-{level}" aria-hidden="true"></span>{label}</dt>'
        f"<dd>{esc(meaning)}</dd></div>"
        for level, (label, meaning) in EVIDENCE.items()
    )
    return f'<dl class="key">{rows}</dl>'


def picture(media: dict, key: str, alt: str, sizes: str, eager: bool = False, cls: str = "") -> str:
    """<picture> for an image the media script produced. Sizes come from src/static/media/manifest.json."""
    if key not in media:
        raise SystemExit(f"shortcode: no image '{key}' in media manifest")
    item = media[key]
    widths = item["widths"]

    def srcset(ext: str) -> str:
        return ", ".join(f'/media/{key}-{w}.{ext} {w}w' for w in widths)

    loading = 'fetchpriority="high"' if eager else 'loading="lazy" decoding="async"'
    klass = f' class="{cls}"' if cls else ""
    return (
        f'<picture{klass}><source type="image/avif" srcset="{srcset("avif")}" sizes="{sizes}">'
        f'<img src="/media/{key}-{widths[-1]}.webp" srcset="{srcset("webp")}" sizes="{sizes}" '
        f'width="{item["w"]}" height="{item["h"]}" alt="{esc(alt)}" {loading}></picture>'
    )


def source_tag(kind: str) -> str:
    if kind not in SOURCES:
        raise SystemExit(f"shortcode: unknown source kind '{kind}'")
    return f'<span class="src src-{kind}">{SOURCES[kind]}</span>'


CS_TOKEN = re.compile(
    r"(?P<com>//[^\n]*|/\*.*?\*/)|(?P<str>\"(?:\\.|[^\"\\])*\")|(?P<num>\b\d+(?:\.\d+)?[fdu]?\b)|"
    r"(?P<kw>\b(?:var|if|else|for|foreach|in|return|new|null|true|false|float|int|bool|void|double|ulong|"
    r"string|class|sealed|readonly|public|private|static|const|is|as|out|ref|continue|break|while|this|"
    r"float3|half|uint)\b)",
    re.S,
)


def highlight(code: str) -> str:
    out, pos = [], 0
    for match in CS_TOKEN.finditer(code):
        out.append(esc(code[pos:match.start()]))
        out.append(f'<span class="t-{match.lastgroup}">{esc(match.group())}</span>')
        pos = match.end()
    out.append(esc(code[pos:]))
    return "".join(out)


def dedent(text: str) -> str:
    lines = text.strip("\n").split("\n")
    indent = min((len(line) - len(line.lstrip()) for line in lines if line.strip()), default=0)
    return "\n".join(line[indent:] for line in lines)


class Shortcodes:
    """[[name key="value"]] ... [[/name]] blocks used inside pages."""

    BLOCK = re.compile(r"\[\[(img|sim|seq|code|video)\b([^\]]*)\]\](.*?)\[\[/\1\]\]", re.S)
    INLINE = re.compile(r"\[\[(ev|key|projects|updated|ridge|partial)\b([^\]]*)\]\]")

    def __init__(self, media: dict, site: dict, partials: dict):
        self.media, self.site, self.partials = media, site, partials
        self.plates = 0

    def expand(self, text: str) -> str:
        self.plates = 0
        text = self.BLOCK.sub(self._block, text)
        text = self.INLINE.sub(self._inline, text)
        # Every plain <h2> gets an id made from its words, so a section can be linked to.
        taken = set(re.findall(r'\bid="([^"]+)"', text))
        sections = []

        def heading(match) -> str:
            name = slug(match.group(1))
            if not name or name in taken:
                return match.group(0)
            taken.add(name)
            sections.append((name, match.group(1)))
            return f'<h2 id="{name}">{match.group(1)}</h2>'

        text = re.sub(r"<h2>(.*?)</h2>", heading, text)
        if "[[toc]]" in text:
            links = "".join(f'<li><a href="#{name}">{title}</a></li>' for name, title in sections)
            text = text.replace("[[toc]]", f'<nav class="toc" aria-label="On this page"><p>On this page</p><ol>{links}</ol></nav>')
        return text

    def _inline(self, match) -> str:
        name, arg = match.group(1), match.group(2).strip()
        if name == "ev":
            return evidence(arg.split())
        if name == "key":
            return evidence_key()
        if name == "ridge":
            return self.partials[f"ridge-{arg}"]
        if name in ("projects", "partial"):
            partial = "project-list" if name == "projects" else arg
            return render(self.partials[partial], [{"site": self.site, "projects": self.site["projects"]}],
                          self.partials)
        return esc(self.site.get("updated", ""))

    def _caption(self, title: str, body: str, kind: str, numbered: bool = True) -> str:
        number = ""
        if numbered:
            self.plates += 1
            number = f'<span class="plate-no">Plate {self.plates}.</span> '
        title = f"<strong>{esc(title)}</strong> " if title else ""
        return f'<figcaption>{number}{title}{body.strip()} {source_tag(kind)}</figcaption>'

    def _block(self, match) -> str:
        name, a, body = match.group(1), attrs(match.group(2)), match.group(3)
        wide = " plate-wide" if a.get("wide") else ""
        if name == "img":
            sizes = a.get("sizes", "(min-width: 70rem) 62rem, 94vw")
            image = picture(self.media, a["src"], a.get("alt", ""), sizes, eager=bool(a.get("eager")))
            return (f'<figure class="plate plate-img{wide}">{image}'
                    f'{self._caption(a.get("title", ""), body, a.get("kind", "capture"))}</figure>')
        if name == "video":
            key = a["src"]
            item = self.media.get(key)
            if not item:
                raise SystemExit(f"shortcode: no video '{key}' in media manifest")
            return (
                f'<figure class="plate plate-video{wide}"><video controls preload="none" playsinline muted loop '
                f'poster="/media/{key}-poster.webp" width="{item["w"]}" height="{item["h"]}">'
                f'<source src="/media/{key}.mp4" type="video/mp4">'
                f'</video>{self._caption(a.get("title", ""), body, a.get("kind", "recording"))}</figure>'
            )
        if name == "seq":
            key = a["src"]
            item = self.media.get(key)
            if not item:
                raise SystemExit(f"shortcode: no sequence '{key}' in media manifest")
            labels = esc(json.dumps(item.get("labels", [])))
            mode = a.get("mode", "frames")
            first = f'/media/{key}-{item["frames"][0]}.webp'
            return (
                f'<figure class="plate plate-seq{wide}" data-seq="{esc(key)}" data-mode="{mode}" '
                f'data-frames="{esc(json.dumps(item["frames"]))}" data-labels="{labels}" '
                f'data-fps="{a.get("fps", "5")}"><div class="seq-stage" style="aspect-ratio:{item["w"]}/{item["h"]}">'
                f'<img src="{first}" width="{item["w"]}" height="{item["h"]}" alt="{esc(a.get("alt", ""))}" '
                f'loading="lazy" decoding="async"></div><div class="seq-bar" hidden></div>'
                f'{self._caption(a.get("title", ""), body, a.get("kind", "lab"))}</figure>'
            )
        if name == "sim":
            ratio = a.get("ratio", "16/9")
            return (
                f'<figure class="plate plate-sim{wide}" data-sim="{esc(a["name"])}">'
                f'<div class="sim-stage" style="aspect-ratio:{ratio}"><canvas aria-label="{esc(a.get("alt", ""))}" '
                f'role="img"></canvas><noscript><p class="sim-off">This demo needs JavaScript. '
                f'Everything else on the site works without it.</p></noscript></div>'
                f'<div class="sim-bar"></div>{self._caption(a.get("title", ""), body, "demo")}</figure>'
            )
        # code
        note = f'<span class="code-by">{esc(a["by"])}</span>' if a.get("by") else ""
        return (
            f'<figure class="code"><pre><code>{highlight(dedent(body))}</code></pre>'
            f'<figcaption><span class="code-path">{esc(a.get("path", ""))}</span>{note}</figcaption></figure>'
        )


# --------------------------------------------------------------------------- build
def digest(*chunks: bytes) -> str:
    h = hashlib.sha256()
    for chunk in chunks:
        h.update(chunk)
    return h.hexdigest()


def front_matter(text: str) -> tuple[dict, str]:
    if not text.startswith("---\n"):
        return {}, text
    head, _, body = text[4:].partition("\n---\n")
    meta = {}
    for line in head.splitlines():
        if line.strip():
            key, _, value = line.partition(":")
            meta[key.strip()] = value.strip()
    return meta, body


def build(check: bool = False) -> str:
    started = time.perf_counter()
    site = tomllib.loads((SRC / "site.toml").read_text("utf-8"))
    partials = {p.stem: p.read_text("utf-8") for p in (SRC / "templates" / "partials").glob("*.html")}
    base = (SRC / "templates" / "base.html").read_text("utf-8")
    manifest = SRC / "static" / "media" / "manifest.json"
    media = json.loads(manifest.read_text("utf-8")) if manifest.exists() else {}

    files: dict[str, bytes] = {}

    # Static files, copied as they are.
    for path in sorted((SRC / "static").rglob("*")):
        if path.is_file() and path.name != "manifest.json":
            files[path.relative_to(SRC / "static").as_posix()] = path.read_bytes()

    # Fonts.
    fonts = {p.name: p.read_bytes() for p in sorted((SRC / "fonts").iterdir()) if p.is_file()}
    fonts_url = f"/fonts/{digest(*fonts.values())[:10]}"
    for name, data in fonts.items():
        files[f"{fonts_url[1:]}/{name}"] = data

    # CSS and JavaScript share one hashed folder.
    css = "\n".join(p.read_text("utf-8") for p in sorted((SRC / "css").glob("*.css")))
    css = css.replace("%FONTS%", fonts_url).encode()
    scripts = {p.relative_to(SRC / "js").as_posix(): p.read_bytes() for p in sorted((SRC / "js").rglob("*.js"))}
    assets_url = f"/assets/{digest(css, *scripts.values())[:10]}"
    files[f"{assets_url[1:]}/site.css"] = css
    for name, data in scripts.items():
        files[f"{assets_url[1:]}/js/{name}"] = data

    for project in site["projects"]:
        project["url"] = f'/work/{project["slug"]}/'
        if project.get("cover"):
            project["cover_html"] = picture(media, project["cover"], project.get("cover_alt", ""),
                                            project.get("cover_sizes", "(min-width: 70rem) 62rem, 94vw"))
            project["cover_source"] = source_tag(project.get("cover_kind", "capture"))
        project["evidence_html"] = evidence(project.get("evidence", []))

    shortcodes = Shortcodes(media, site, partials)
    pages = []
    for path in sorted((SRC / "pages").rglob("*.html")):
        meta, body = front_matter(path.read_text("utf-8"))
        rel = path.relative_to(SRC / "pages").with_suffix("").as_posix()
        if rel in ("index", "404"):
            out, url = f"{rel}.html", "/" if rel == "index" else "/404.html"
        else:
            out, url = f"{rel}/index.html", f"/{rel}/"
        project = next((p for p in site["projects"] if p["url"] == url), None)
        page = {
            "title": meta.get("title", site["name"]),
            "description": meta.get("description", site["description"]),
            "url": url,
            "canonical": site["url"].rstrip("/") + url,
            "image": site["url"].rstrip("/") + meta.get("image", site["image"]),
            "kind": meta.get("kind", "page"),
            "noindex": meta.get("noindex") == "true",
            "home": url == "/",
            "project": project,
        }
        page["full_title"] = page["title"] if page["home"] else f'{page["title"]} | {site["name"]}'
        nav = [dict(item, current=(url == item["url"] or (item["url"] != "/" and url.startswith(item["url"]))
                                   or (item.get("section") and url.startswith(item["section"]))))
               for item in site["nav"]]
        jsonld = person_jsonld(site) if page["home"] else None
        context = {
            "site": site, "page": page, "nav": nav, "assets": assets_url, "fonts": fonts_url,
            "build": BUILD_TOKEN, "year": datetime.now(timezone.utc).year,
            "content": shortcodes.expand(body),
            "jsonld": json.dumps(jsonld, ensure_ascii=False).replace("</", "<\\/") if jsonld else "",
        }
        files[out] = render(base, [context], partials).encode()
        if not page["noindex"]:
            pages.append(page)

    # Old addresses keep working.
    for old, new in site.get("redirects", {}).items():
        target = site["url"].rstrip("/") + new
        files[old.lstrip("/")] = (
            f'<!doctype html><html lang="en"><meta charset="utf-8"><title>Moved</title>'
            f'<link rel="canonical" href="{target}"><meta name="robots" content="noindex">'
            f'<meta http-equiv="refresh" content="0; url={new}"><p>This page moved to <a href="{new}">{new}</a>.</p>'
        ).encode()

    # No <lastmod>: the build does not know when a page last changed, and a date stamped at build
    # time would give the same sources a different build id every day.
    urls = "".join(f"<url><loc>{p['canonical']}</loc></url>" for p in pages)
    files["sitemap.xml"] = (
        f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>'
    ).encode()
    files["robots.txt"] = f"User-agent: *\nAllow: /\nSitemap: {site['url'].rstrip('/')}/sitemap.xml\n".encode()
    files[".nojekyll"] = b""

    # The build id covers everything that is served.
    build_id = digest(*(name.encode() + data for name, data in sorted(files.items())))[:12]
    files["build.json"] = json.dumps({"build": build_id}).encode()

    # Bring dist/ in line with `files`: write what changed, remove what is no longer built. Nothing is
    # wiped first, so the preview server never serves a half-empty folder.
    for name, data in files.items():
        target = OUT / name
        if name.endswith(".html"):
            data = data.replace(BUILD_TOKEN.encode(), build_id.encode())
        if target.is_file() and target.read_bytes() == data:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    if OUT.exists():
        for path in sorted(OUT.rglob("*"), reverse=True):
            if path.is_file() and path.relative_to(OUT).as_posix() not in files:
                path.unlink(missing_ok=True)
            elif path.is_dir() and not any(path.iterdir()):
                path.rmdir()

    took = (time.perf_counter() - started) * 1000
    print(f"built {len(files)} files, build {build_id}, {took:.0f} ms")
    if check:
        broken = check_links(files)
        for page, link in broken:
            print(f"  broken link in {page}: {link}")
        if broken:
            raise SystemExit(1)
        print("  links ok")
    return build_id


def person_jsonld(site: dict) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "Person",
        "name": site["name"],
        "url": site["url"],
        "description": site["description"],
        "jobTitle": "Game development student",
        "alternateName": site["handle"],
        "sameAs": [site["github"]],
        "knowsLanguage": ["nl", "en"],
        "address": {"@type": "PostalAddress", "addressRegion": "Overijssel", "addressCountry": "NL"},
    }


LINK = re.compile(r'(?:href|src|poster)="(/[^"#?]*)')
SRCSET = re.compile(r'srcset="([^"]+)"')


def check_links(files: dict) -> list:
    broken = []
    for name, data in files.items():
        if not name.endswith(".html"):
            continue
        text = data.decode()
        links = set(LINK.findall(text))
        for group in SRCSET.findall(text):
            links.update(part.strip().split(" ")[0] for part in group.split(","))
        for link in sorted(links):
            target = link.lstrip("/")
            if link.endswith("/"):
                target += "index.html"
            if target and target not in files:
                broken.append((name, link))
    return broken


# --------------------------------------------------------------------------- local server
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_error(self, code, message=None, explain=None):
        page = OUT / "404.html"
        if code == 404 and page.exists():
            body = page.read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().send_error(code, message, explain)

    def log_message(self, *args):
        pass


def snapshot() -> float:
    return max((p.stat().st_mtime for p in SRC.rglob("*") if p.is_file()), default=0.0)


def watch():
    seen = snapshot()
    while True:
        time.sleep(0.5)
        now = snapshot()
        if now != seen:
            seen = now
            try:
                build()
            except SystemExit as error:
                print(f"build failed: {error}")
            except Exception as error:  # keep serving the last good build
                print(f"build failed: {error!r}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serve", action="store_true", help="serve dist/ and rebuild when src/ changes")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--check", action="store_true", help="fail on broken internal links")
    args = parser.parse_args()
    build(check=args.check)
    if args.serve:
        threading.Thread(target=watch, daemon=True).start()
        server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(OUT)))
        print(f"serving http://127.0.0.1:{args.port}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            sys.exit(0)


if __name__ == "__main__":
    main()
