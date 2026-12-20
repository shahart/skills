# AGENTS.md

## Project shape
- This repo is a small, stdlib-only Python tool (no package manifest/lockfile/deps). Main docs: `README.md` and `SKILL.md`.
- Real code lives in `scripts/`: `render_tree.py` is the CLI entrypoint (`build_validated_svg` handles render+validation/retry), with logic split across `gedcom.py` (parse/validate/branch filtering), `layout.py`, `svg_renderer.py` (SVG build/validation), and `constants.py`.
- `docs/` is the static GitHub Pages web app that ports the renderer to run locally in the browser (no server upload). `index.html` loads `app.js` plus the modules in `docs/js/` (core helpers, GEDCOM parse/validate, layout, SVG render/validate, UI) as ordered plain scripts sharing a `window.FamilyTree` namespace; `app.js` is a thin entrypoint that also preserves the `require('docs/app.js')` CommonJS API. `.github/workflows/pages.yml` deploys `docs/` to Pages.
- Tests: Python `unittest` in `tests/test_render_tree.py` and `tests/test_web_app.py` (imports `scripts/` via `sys.path`) and Node built-in tests split across `tests/web_app.*.test.cjs` (shared helper: `tests/web_app.helpers.cjs`) for the web port. `examples/` holds tracked demo GEDCOM/SVG files; `family-tree-export/` may contain locally generated output.

## Commands
- Run Python tests: `python3 -m unittest discover -s tests -v`
- Run web (JS) tests: `node --test tests/web_app*.test.cjs` (syntax is checked by one of those tests)
- Render demo: `python3 scripts/render_tree.py examples/demo-family.ged --output-dir examples --title "The Morgan-Reed family" --root-name "Alex Morgan"`
- Validate a GEDCOM only: `python3 scripts/render_tree.py /path/to/tree.ged --check-gedcom`
- List/select branches (requires a matching `--root-name`): `python3 scripts/render_tree.py examples/demo-family.ged --root-name "Alex Morgan" --list-branches`

## Working notes / gotchas
- Keep the renderer dependency-free (standard library). Preserve GEDCOM privacy: do not upload/sample real GEDCOMs externally; they contain personal data.
- CLI writes `family-tree.svg` into `--output-dir` (default `./family-tree-export`). If `gedcom` arg is omitted, it picks the newest `*.ged`/`*.GED` in `~/Downloads`.
- Rendering validates GEDCOM refs plus SVG/XML, card/connector presence, sex colors, and sibling order; it raises before writing on validation failure. `--omit-conflicting-families` is a review-only fallback (keeps people, but omits conflicting family links/labels and prints warnings) — not a source-data fix.
- `.gitignore` ignores `*.svg` and `*.ged`; the `examples/` demo files are intentionally tracked already. Avoid committing real/generated personal GEDCOMs or large local exports by accident.
