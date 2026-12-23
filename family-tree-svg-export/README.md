# Family tree SVG export

Render a GEDCOM family tree as a large, zoomable SVG on your computer. The renderer includes GEDCOM checks, relationship connectors, chronological sibling ordering, adjacent spouse cards, extra space between couple groups, and layout that centers children under their parents where overlapping family relationships allow. Documented marriages with no listed children get a hollow marker at the union. Cards use soft sex-based colors.

## Render a tree

```bash
python3 scripts/render_tree.py /path/to/tree.ged \
  --output-dir ./family-tree-export \
  --title "Family Tree"
```

To check GEDCOM references before rendering:

```bash
python3 scripts/render_tree.py /path/to/tree.ged --check-gedcom
```

The check also warns about a death date before a person's birth date and a child born more than a year after a recorded parent's death. Approximate or ranged dates are skipped, and a posthumous birth within a year is allowed.

The output is `family-tree.svg` in the chosen output directory. See [the skill instructions](SKILL.md) for options and validation details.

## Select branches

List branch selectors for a person in the fictional demo GEDCOM, then combine any selectors to render only those branches:

```bash
python3 scripts/render_tree.py examples/demo-family.ged \
  --root-name "Alex Morgan" \
  --list-branches

python3 scripts/render_tree.py examples/demo-family.ged \
  --root-name "Alex Morgan" \
  --include-branch ancestor:@I2@ \
  --include-branch descendant:@I7@ \
  --output-dir ./family-tree-export
```

The list includes each direct ancestor side, the sibling family, each child descendant branch, and each root spouse's ancestor branch. `all` combines them. Spouses attached to a selected branch are included, but their parents and siblings are not expanded unless they are the root's spouse and that spouse-ancestor branch is selected. For example, selecting Taylor Morgan's branch includes Robin Clark as Taylor's spouse, without expanding Robin's parents or siblings.

If the selected branch contains duplicate GEDCOM family records for the same couple, the output combines their children under the latest non-divorced union record so an earlier divorce event does not label the current union.

Hide specific people while keeping their relatives with repeatable `--exclude-person`. Use a full name or a unique name fragment; ambiguous fragments are rejected. Excluding one parent keeps the other parent and children, with connectors updated:

```bash
python3 scripts/render_tree.py tree.ged --exclude-person "Full Name" --output-dir ./family-tree-export
```

For a GEDCOM with inconsistent family layout, `--omit-conflicting-families` retries rendering after omitting family records that fail generation-row or sibling-order validation. Every person remains in the SVG, but omitted family links and event labels are absent; the command reports each omitted family. Use this to inspect the rest of a tree while correcting its source data.

## Demo

The [fictional GEDCOM sample](examples/demo-family.ged) contains 14 people across four generations. Its [rendered SVG](examples/family-tree.svg) shows marriage dates and places, divorced parents (with the divorce date), three children from the first marriage, Jamie's new wife and two children from the second marriage, and one grandchild.

Recreate it with:

```bash
python3 scripts/render_tree.py examples/demo-family.ged \
  --output-dir examples \
  --title "The Morgan-Reed family" \
  --root-name "Alex Morgan"
```

## Browser-based alternative

[Topola Genealogy Viewer](https://pewu.github.io/topola-viewer/) is an interactive GEDCOM viewer that can export charts to PDF, PNG, or SVG. Its [project README](https://github.com/PeWu/topola-viewer#readme) says it supports loading a GEDCOM from a local file and that files do not leave your computer. Open the viewer, choose its **Load from file** option, select your GEDCOM, then use its export or print controls.

Topola is a convenient option when you want to explore the tree and export a chart in the browser. This project provides a local Python renderer with validation and layout tailored to its output.

[Family Echo](https://www.familyecho.com/) Free online tree editor for building and printing trees with GEDCOM import support/exit