import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Optional local demo GEDCOMs: they are gitignored, so CI may not have them.
UNCLE_NIECE_GED = ROOT / "examples" / "uncle-niece-marriage.ged"
CROSS_ROW_GED = ROOT / "examples" / "demo-cameron-marries-alex.ged"


def run_node(code: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["node", "--input-type=commonjs", "-e", code],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


class WebAppTests(unittest.TestCase):
    def test_docs_app_js_has_valid_syntax(self):
        result = subprocess.run(["node", "--check", "docs/app.js"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, msg=result.stderr or result.stdout)

    def test_web_renderer_smoke_matches_demo(self):
        code = r"""
const fs=require('fs');
const app=require('./docs/app.js');
const text=fs.readFileSync('examples/demo-family.ged','utf8');
const {people,families}=app.parseGedcom(text);
const summary=app.validateGedcom(people,families);
const res=app.buildValidatedSvg(people,families,'The Morgan-Reed family','Alex Morgan',false);
console.log(JSON.stringify({
  summary,
  validation: res.validation,
  omitted: res.omitted,
  peopleCount: res.built.peopleCount,
  familyCount: res.built.familyCount,
  minLevel: res.built.minLevel,
  maxLevel: res.built.maxLevel,
  hasSvg: res.built.svg.startsWith('<svg ') && res.built.svg.trim().endsWith('</svg>'),
}));
"""
        result = run_node(code)
        self.assertEqual(result.returncode, 0, msg=result.stderr or result.stdout)
        data = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertEqual(data["summary"], {"people": 14, "families": 5, "relationships": 8, "warnings": []})
        self.assertEqual(data["validation"], {"people": 14, "relationships": 5, "sibling_groups": 2})
        self.assertEqual(data["omitted"], [])
        self.assertEqual([data["peopleCount"], data["familyCount"], data["minLevel"], data["maxLevel"]], [14, 5, -1, 2])
        self.assertTrue(data["hasSvg"])

    @unittest.skipUnless(UNCLE_NIECE_GED.exists(), "optional fixture examples/uncle-niece-marriage.ged is not checked in")
    def test_web_renderer_omit_conflicting_families(self):
        code = r"""
const fs=require('fs');
const app=require('./docs/app.js');
const text=fs.readFileSync('examples/uncle-niece-marriage.ged','utf8');
const {people,families}=app.parseGedcom(text);
const res=app.buildValidatedSvg(people,families,'Uncle-niece marriage demo',null,true);
console.log(JSON.stringify({validation: res.validation, omitted: res.omitted, familyCount: Object.keys(res.active).length}));
"""
        result = run_node(code)
        self.assertEqual(result.returncode, 0, msg=result.stderr or result.stdout)
        data = json.loads(result.stdout.strip().splitlines()[-1])
        # @F1@ is the conflicting family in this graph; omitting it makes layout valid.
        self.assertEqual(data["omitted"], ["@F1@"])
        self.assertEqual(data["validation"]["people"], 8)
        self.assertEqual(data["familyCount"], 3)
        self.assertGreaterEqual(data["validation"]["relationships"], 2)

    @unittest.skipUnless(CROSS_ROW_GED.exists(), "optional fixture examples/demo-cameron-marries-alex.ged is not checked in")
    def test_web_renderer_cross_row_childless_marriage_errors_like_cli(self):
        code = r"""
const fs=require('fs');
const app=require('./docs/app.js');
const text=fs.readFileSync('examples/demo-cameron-marries-alex.ged','utf8');
const {people,families}=app.parseGedcom(text);
try {
  app.buildValidatedSvg(people,families,'Demo',null,false);
  console.log(JSON.stringify({ok:true}));
} catch (e) {
  console.log(JSON.stringify({ok:false, message: e.message}));
}
"""
        result = run_node(code)
        self.assertEqual(result.returncode, 0, msg=result.stderr or result.stdout)
        data = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertFalse(data["ok"])
        # JS layout may resolve this case differently than Python; either a
        # layout conflict or the cross-row marker validation is an acceptable
        # fail-fast outcome (no SVG produced).
        self.assertTrue(
            ("cannot be laid out" in data["message"]) or ("childless-marriage markers do not match" in data["message"]),
            msg=data["message"],
        )
