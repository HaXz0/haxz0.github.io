#!/usr/bin/env python3
"""Turns source captures into the web images, frame sequences and clips the site uses.

    python3 tools/media.py            convert everything that is missing
    python3 tools/media.py --force    convert everything again
    python3 tools/media.py hollowkin  only entries whose key starts with "hollowkin"

Needs ImageMagick 7 (`magick`) and ffmpeg. The site build itself needs neither: the converted files
and src/static/media/manifest.json are committed.

Entries live in tools/media.toml. Each source is written as "root:file"; the roots are folders on
this computer and are listed in tools/media.roots.toml, which is not committed.
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "static" / "media"
MANIFEST = OUT / "manifest.json"


def run(*command: str) -> str:
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        sys.exit(f"failed: {' '.join(command)}\n{result.stderr}")
    return result.stdout


def resolve(source: str, roots: dict) -> Path:
    root, _, name = source.partition(":")
    if root not in roots:
        sys.exit(f"unknown root '{root}' (add it to tools/media.roots.toml)")
    path = Path(roots[root]).expanduser() / name
    if not path.exists():
        sys.exit(f"missing source: {path}")
    return path


def prepared(entry: dict, source: Path, work: Path, at=None) -> Path:
    """Apply frame grab, crop and levels once; return a PNG to scale from."""
    target = work / f"{abs(hash((str(source), at, entry.get('crop'), entry.get('level'))))}.png"
    if at is not None:
        grab = work / "grab.png"
        run("ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i", str(source), "-frames:v", "1", str(grab))
        source = grab
    command = ["magick", str(source)]
    if entry.get("crop"):
        command += ["-crop", entry["crop"], "+repage"]
    if entry.get("level"):
        command += ["-level", entry["level"]]
    run(*command, "-strip", str(target))
    return target


def size(path: Path) -> tuple[int, int]:
    w, h = run("magick", "identify", "-format", "%w %h", str(path)).split()
    return int(w), int(h)


def image(entry: dict, roots: dict, work: Path, force: bool) -> dict:
    key = entry["key"]
    base = prepared(entry, resolve(entry["src"], roots), work, entry.get("at"))
    w, h = size(base)
    widths = [x for x in entry.get("widths", [800, 1600]) if x <= w] or [w]
    for width in widths:
        for ext, quality in (("avif", entry.get("avif", 52)), ("webp", entry.get("webp", 80))):
            target = OUT / f"{key}-{width}.{ext}"
            if target.exists() and not force:
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            run("magick", str(base), "-resize", f"{width}x", "-quality", str(quality), str(target))
    top = widths[-1]
    return {"w": top, "h": round(h * top / w), "widths": widths}


def sequence(entry: dict, roots: dict, work: Path, force: bool) -> dict:
    key, width = entry["key"], entry.get("width", 1280)
    names, dims = [], None
    frames = entry.get("frames")
    if entry.get("strip"):
        # One capture that holds several frames side by side: cut it into tiles first.
        cut = work / key.replace("/", "_")
        cut.mkdir(exist_ok=True)
        run("magick", str(resolve(entry["strip"], roots)), "-crop", entry["tile"], "+repage", str(cut / "f_%02d.png"))
        frames = sorted(cut.glob("f_*.png"))[: entry.get("count", 99)]
    for index, source in enumerate(frames):
        name = f"{index:02d}"
        target = OUT / f"{key}-{name}.webp"
        names.append(name)
        if target.exists() and not force:
            dims = dims or size(target)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        base = prepared(entry, source if isinstance(source, Path) else resolve(source, roots), work)
        run("magick", str(base), "-resize", f"{width}x>", "-quality", str(entry.get("webp", 76)), str(target))
        dims = dims or size(target)
    return {"w": dims[0], "h": dims[1], "frames": names, "labels": entry.get("labels", [])}


def video(entry: dict, roots: dict, work: Path, force: bool) -> dict:
    key, width = entry["key"], entry.get("width", 1280)
    source = resolve(entry["src"], roots)
    target = OUT / f"{key}.mp4"
    poster = OUT / f"{key}-poster.webp"
    target.parent.mkdir(parents=True, exist_ok=True)
    if force or not target.exists():
        run("ffmpeg", "-v", "error", "-y", "-ss", str(entry["start"]), "-t", str(entry["duration"]), "-i", str(source),
            "-an", "-vf", f"scale={width}:-2,fps={entry.get('fps', 30)}", "-c:v", "libx264", "-preset", "slow",
            "-crf", str(entry.get("crf", 27)), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(target))
    if force or not poster.exists():
        grab = work / "poster.png"
        run("ffmpeg", "-v", "error", "-y", "-ss", str(entry.get("poster", entry["start"])), "-i", str(source),
            "-frames:v", "1", "-vf", f"scale={width}:-2", str(grab))
        run("magick", str(grab), "-quality", "80", str(poster))
    w, h = size(poster)
    return {"w": w, "h": h, "seconds": entry["duration"]}


def main():
    force = "--force" in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    spec = tomllib.loads((ROOT / "tools" / "media.toml").read_text("utf-8"))
    roots_file = ROOT / "tools" / "media.roots.toml"
    roots = tomllib.loads(roots_file.read_text("utf-8")) if roots_file.exists() else {}
    manifest = json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {}
    wanted = lambda key: not only or any(key.startswith(prefix) for prefix in only)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for kind, convert in (("image", image), ("sequence", sequence), ("video", video)):
            for entry in spec.get(kind, []):
                if not wanted(entry["key"]):
                    continue
                manifest[entry["key"]] = convert(entry, roots, work, force)
                print(f"{kind:9} {entry['key']}")
    MANIFEST.write_text(json.dumps(manifest, indent=1, sort_keys=True) + "\n", "utf-8")


if __name__ == "__main__":
    main()
