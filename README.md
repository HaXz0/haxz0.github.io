# haxz0.github.io

Portfolio and CV of Leo van Dalfsen. Live at <https://haxz0.github.io/>.

A static site. One Python script builds it, GitHub Actions publishes it to GitHub Pages. It has no
dependencies beyond Python 3.11 or newer, and it loads nothing from other servers.

The site was designed, written and built by Claude (an AI model) from Leo's brief. The page
[How I work](https://haxz0.github.io/method/#this-site) says so on the site itself.

## Build and preview

```bash
python3 build.py --serve
```

Opens a preview at <http://127.0.0.1:4173> and rebuilds when a file under `src/` changes.
Restart it after changing `build.py` itself.

```bash
python3 build.py --check
```

Builds into `dist/` and fails if any internal link or file reference is broken. The deployment runs
this same command.

## Layout

| Path | What it holds |
|---|---|
| `src/site.toml` | Name, contact, navigation, the project list, redirects from old addresses |
| `src/pages/` | One HTML file per page. `work/<slug>.html` is a case study |
| `src/templates/` | The page shell and the partials (masthead, footer, project list, CV parts) |
| `src/css/` | Styles, joined in file-name order. Colours and type sizes are in `00-tokens.css` |
| `src/js/site.js` | Theme switch, freshness check, lazy start of demos and sequences |
| `src/js/plates/` | One file per interactive demo |
| `src/fonts/` | Piazzolla and B612 Mono, with their licences |
| `src/static/` | Copied as it is. `media/` holds the converted captures |
| `tools/media.py` | Converts source captures into web images, sequences and clips |
| `tools/og-card.html` | Source of the share image |
| `build.py` | The generator |

## Writing a page

A page starts with a few `key: value` lines between `---` markers (`title`, `description`, `kind`),
followed by HTML. Shortcodes do the repetitive parts:

```
[[img src="hollowkin/stalker" kind="lab" alt="What the picture shows" title="Short title."]]Caption.[[/img]]
[[video src="pewpewarena/intro" kind="recording" title="Short title."]]Caption.[[/video]]
[[seq src="hollowkin/weather" mode="fade" kind="capture" alt="..." title="..."]]Caption.[[/seq]]
[[sim name="gait" ratio="16/7" alt="..." title="..."]]Caption.[[/sim]]
[[code path="Scripts/File.cs" by="Written by an AI coding agent"]]
code
[[/code]]
[[ev built tested]]   evidence marks for the claim that follows (put the paragraph in class="claim")
[[key]]               the legend for those marks
```

`kind` says where a picture comes from and prints a label under it: `capture`, `lab` (automated test
run), `build` (release build), `editor` (editor render), `recording`, `demo`, `concept`.

Evidence marks: `built`, `experimental`, `planned`, `tested` (automated), `played` (by a person),
`concept`. Use the lowest one that is true.

## Adding a project

1. Add a `[[projects]]` entry to `src/site.toml`. The order there is the order on the home page and CV.
2. Add `src/pages/work/<slug>.html`. Copy the header of an existing case study.
3. Add its captures to `tools/media.toml`, run `python3 tools/media.py`, and commit the new files
   under `src/static/media/`.

## Media

`tools/media.py` needs ImageMagick 7 and ffmpeg. The build does not: converted files and
`src/static/media/manifest.json` are committed.

Sources are written as `root:file` in `tools/media.toml`. The roots are folders on your own computer.
Copy `tools/media.roots.example.toml` to `tools/media.roots.toml` (not committed) and fill them in.

The share image is a screenshot of `tools/og-card.html` at 1200 x 630:

```bash
firefox --headless --screenshot "$PWD/og.png" --window-size=1200,630 "file://$PWD/tools/og-card.html"
```

Convert the result to `src/static/media/og.jpg`.

## CV as PDF

`src/static/leo-van-dalfsen-cv.pdf` is a print of the CV page. After changing the CV, make it again
and commit it:

```bash
python3 tools/cv_pdf.py
```

It needs Firefox and geckodriver.

## Contact address

`email` in `src/site.toml` is empty, so the footer and the CV point to the GitHub profile. Fill it in
to show a mail link in both places.

## Deployment

Every push to `main` runs `.github/workflows/pages.yml`: build, link check, publish. Pages is set to
"GitHub Actions" as its source.

CSS and JavaScript are published under a folder named after a hash of their content, so a browser can
never pair a new page with old styles. Each page also carries a build number and compares it with
`/build.json` on load. If the page came from a cache and is out of date, it reloads itself once.

## Rolling back

To a previous version of this site: revert the commit on `main` and push. The workflow publishes
the reverted state.

To the site as it was before December 2026: it is kept on the branch `archive/site-v1-2026-12-09`
and under the tag `v1-original`. Point Pages back at that branch:

```bash
gh api -X PUT repos/HaXz0/haxz0.github.io/pages -f build_type=legacy -f 'source[branch]=archive/site-v1-2026-12-09' -f 'source[path]=/'
```

To return to the current site afterwards:

```bash
gh api -X PUT repos/HaXz0/haxz0.github.io/pages -f build_type=workflow
```

## Rights

The text, captures and clips are Leo van Dalfsen's, except where a caption credits a teammate.
Please do not reuse them without asking. The fonts are under the SIL Open Font License; their
licence texts are in `src/fonts/`.
