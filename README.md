# Leo van Dalfsen — portfolio

Static website, no frameworks, accounts, API keys, build step or external runtime dependencies. English by design. All illustrations are illustrative placeholders, not actual screenshots. Replace them with real project images when ready. The CV deliberately omits private contact information, exact home location, and unconfirmed work history; review and expand the content before publication. Add a professional email and verified LinkedIn URL when available. All project status and personal details should be checked by the owner before making the site public.

## Preview locally

Open `index.html` in a browser, or use `python3 -m http.server 8000` inside this folder and open `http://localhost:8000`.

## GitHub Pages

1. Create a new **public** repository named `haxz0.github.io` on the HaXz0 account (do not create a repository inside an existing game project).
2. Upload all contents of this folder, not the folder itself, to the `main` branch. The repository root must contain `index.html` and the `assets` and `projects` folders. Include `.nojekyll` if possible.
3. Go to Settings > Pages, choose Deploy from a branch, select `main` and `/ (root)`, then Save.
4. After the deployment succeeds, visit https://haxz0.github.io/.

GitHub documentation: https://docs.github.com/en/pages/quickstart

Alternatively, after creating an empty repository and authenticating GitHub CLI, run these commands **inside this folder**:

```sh
git init -b main
git add .
git commit -m "Publish developer portfolio"
git remote add origin https://github.com/HaXz0/haxz0.github.io.git
git push -u origin main
```

If the repo already contains a commit, clone it first and copy the website contents into the clone instead. Never force-push over existing content.

## Maintenance

- `index.html`: home, project cards, skills, education, contact.
- `projects/`: individual case studies. Links and claims about House of Ghosts and Chess Defense are based on inspected repository files; the other projects use earlier project descriptions and are not independently validated.
- `cv.html`: printable web CV. The separate PDF in `assets` must also be updated when the CV changes.
- `style.css`, `script.js`: site appearance, mobile navigation, project filters and CV print action.
- `assets/`: replace concept SVG illustrations with genuine screenshots; update corresponding image paths, alt text and labels in HTML.
- `robots.txt`, `sitemap.xml`: search indexing; update URLs if switching to a custom domain.

No existing game repository is modified by this package.
