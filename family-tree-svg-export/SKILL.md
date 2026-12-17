---
name: family-tree-svg-export
description: Render a GEDCOM family tree locally as a zoomable SVG with validation and optional chronological sibling ordering.
---

# Family tree SVG export

Use this skill when someone wants a large, shareable image of a family tree stored in a GEDCOM file.

## Workflow

1. Export the intended family tree from its genealogy service or desktop application as a GEDCOM file.
2. Keep the GEDCOM local. It contains private family names, dates, and relationships; do not upload it to an online converter. GEDCOM export does not contain the actual photo files, and this renderer does not add photos.
3. Render it with the bundled standard-library Python script:

   ```bash
   python3 /path/to/family-tree-svg-export/scripts/render_tree.py /path/to/tree.ged \
     --output-dir /path/to/family-tree-export \
     --title "Family Tree · אילן יוחסין" \
     --root-name "Person Name"
   ```

   The GEDCOM path is optional: if omitted, the script uses the newest `.ged` file in `~/Downloads`. `--root-name` is optional; when omitted or unmatched, the renderer centers generations around the most-connected person. Siblings with birth dates are ordered oldest to youngest; unknown dates follow known dates. Spouses stay adjacent, couple groups have extra horizontal space, and the layout centers each child group under its parents where overlapping family relationships allow. A family with a recorded `MARR` event and no `CHIL` records gets a hollow marker at the union. This marker reflects the GEDCOM record, which may omit children. The output is `family-tree.svg` in the chosen output folder. The SVG is vector-based, supports Hebrew text, and can be zoomed or sent to a large-format printer.

   To make a smaller tree, use `--root-name "Person Name" --list-branches` to list that person's parent-side ancestor branches, sibling family, individual child descendant branches, and spouse-ancestor branches. Pass one or more listed selectors with repeatable `--include-branch`; `--include-branch all` combines them. A spouse attached to a selected branch is included to complete the family connection, but their parents and siblings are not expanded unless that person is the root's spouse and their spouse-ancestor branch is selected. Duplicate GEDCOM family records for the same couple are merged in the selected view: children are preserved and metadata comes from the latest non-divorced union, avoiding stale event labels on a current marriage.

   Hide a person without removing their other relatives using repeatable `--exclude-person "Full Name"`. A unique name fragment is accepted; ambiguous fragments produce an error. Remaining spouses and children stay connected where the GEDCOM records allow it. Excluding a child does not falsely mark their parents as a childless married couple.

   If family layout validation fails, `--omit-conflicting-families` can make a review SVG. It omits family records that fail generation-row, sibling-order, or connector checks, keeps every person card, and reports the omitted family IDs. This temporary view has missing connectors and event labels for those records; fix the source GEDCOM before treating it as a complete chart.

## Validation

Validate a downloaded GEDCOM before rendering with:

```bash
python3 /path/to/family-tree-svg-export/scripts/render_tree.py /path/to/tree.ged --check-gedcom
```

This checks that family records only reference existing people and that each person's `FAMS`/`FAMC` references point to existing families. It also reports warnings for reciprocal-link mismatches, a person's death date preceding their birth date, and a child born more than a year after a recorded parent's death. The chronology checks use exact or sufficiently precise dates and skip approximate or ranged dates. A posthumous birth within a year is allowed. Rendering still proceeds to its separate layout validation. If layout validation reports a family split across generation rows, it now lists the family, each parent's and child's name and GEDCOM ID, and the SVG row coordinates. Check those IDs and their family links in the source tree; it usually indicates the relationship graph assigns one person to conflicting generations.

Family `MARR` events display their recorded `DATE` and `PLAC` beside the spouse connector. Family `DIV` events are shown with a dashed spouse connector and a `Divorced` label; any recorded divorce `DATE` appears beside it. A person may appear in multiple family records, so remarriages and children from later relationships are supported. Parent-to-child connections remain intact. Each render validates that the SVG is well-formed XML, every GEDCOM individual appears exactly once, family references point to existing people, every recorded parent and child has a connector reaching the card, family connectors use distinct lanes within a generation gap, person cards stay inside the SVG canvas, sex colors match GEDCOM `SEX`, and siblings are in oldest-first order. It stops before writing the output if a validation fails.

Run the standard-library tests with:

```bash
python3 -m unittest discover -s /path/to/family-tree-svg-export/tests -v
```

## Notes from the observed export

- A prior source export contained 96 people; later exports can be larger and should be preflighted before rendering.
- The downloaded GEDCOM declared UTF-8. The renderer uses UTF-8 with replacement for invalid bytes; if a future GEDCOM uses another character set, inspect its `CHAR` header and adjust decoding before rendering.
- Firefox's print-to-PDF flow did not produce a useful poster in this run: the default fit-to-width output shrank the chart to one standard page, while 100% scale split vertically and clipped the very wide SVG. Prefer the SVG as the deliverable. If a PDF is required, verify that all chart width appears in the PDF before sharing it.
- Family relationships in the source GEDCOM were correct for the reviewed examples. The earlier chart made them ambiguous because spouse endpoints were not individually attached to the union bar and family buses could overlap at the same generation height. The renderer now gives each spouse and child an explicit stem and assigns separate lanes to families in the same generation gap. Card fills use soft blue for GEDCOM `M`, soft rose for `F`, and a neutral fill when sex is missing or unspecified.
- Review the resulting SVG locally to confirm names, generation layout, and coverage before sharing. The chart includes all individual records and available birth/death dates from the export; it is not a substitute for checking the source tree for errors.
