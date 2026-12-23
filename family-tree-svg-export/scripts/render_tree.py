#!/usr/bin/env python3
"""Command-line entry point for the local GEDCOM-to-SVG renderer."""

from __future__ import annotations

import argparse
import re
from pathlib import Path

from constants import DEFAULT_OUT, SEX_COLORS, SVG_NAMESPACES, SVG_NS, UNSPECIFIED_COLOR
from gedcom import (
    available_branches,
    birth_sort_key,
    exclude_people,
    include_family_branches,
    parse_gedcom,
    parse_exact_gedcom_date,
    print_branch_list,
    resolve_root_person,
    validate_gedcom,
)
from svg_renderer import build_svg, validate_svg


def build_validated_svg(people, families, title, root_name, omit_conflicting_families=False, omit_cross_row_marriages=False):
    """Build and validate an SVG, optionally dropping families with row/render conflicts."""
    active_families = dict(families)
    omitted = []
    while True:
        result = build_svg(people, active_families, title, root_name, omit_cross_row_marriages=omit_cross_row_marriages)
        try:
            validation = validate_svg(people, active_families, result[0], omit_cross_row_marriages=omit_cross_row_marriages)
            return result, validation, active_families, omitted
        except ValueError as exc:
            message = str(exc)
            match = re.match(r"family (\S+) cannot be laid out:", message)
            if match is None:
                match = re.match(r"siblings in family (\S+) are not ordered", message)
            if match is None:
                match = re.match(r"family (\S+) connector does not attach", message)
            if not omit_conflicting_families or not match or match.group(1) not in active_families:
                raise
            family_id = match.group(1)
            del active_families[family_id]
            omitted.append(family_id)
            print(f"Warning: omitted invalid family {family_id} for this render; its connectors and event labels are excluded.")


def main():
    parser = argparse.ArgumentParser(description="Render a GEDCOM family tree as a large vector SVG.")
    parser.add_argument("gedcom", nargs="?", type=Path, help="GEDCOM file; defaults to the newest .ged file in ~/Downloads")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUT, help=f"output folder (default: {DEFAULT_OUT})")
    parser.add_argument("--title", default="Family Tree · אילן יוחסין", help="chart title")
    parser.add_argument("--root-name", help="name of the person to center the generations around")
    parser.add_argument("--check-gedcom", action="store_true", help="validate GEDCOM family references without rendering")
    parser.add_argument("--list-branches", action="store_true", help="list branch choices for --root-name without rendering")
    parser.add_argument("--include-branch", action="append", help="include a selector from --list-branches; may be repeated")
    parser.add_argument("--exclude-person", action="append", default=[], metavar="NAME", help="hide one person by full name or unique name fragment; may be repeated")
    parser.add_argument("--omit-conflicting-families", action="store_true", help="temporarily omit family records failing generation or sibling-order validation; keep all people visible")
    # parser.add_argument("--omit-cross-row-marriages", action="store_true", help="temporarily omit marriage/divorce markers for spouse pairs laid out on different generation rows; keep the people and other links visible")
    args = parser.parse_args()
    source = args.gedcom
    if source is None:
        downloads = Path.home() / "Downloads"
        candidates = list(downloads.glob("*.ged")) + list(downloads.glob("*.GED"))
        if not candidates:
            parser.error("pass a GEDCOM path or place a .ged file in ~/Downloads")
        source = max(candidates, key=lambda path: path.stat().st_mtime)
    if not source.is_file():
        parser.error(f"GEDCOM file not found: {source}")
    people, families = parse_gedcom(source)
    if not people:
        parser.error(f"no individual records found in {source}")
    try:
        gedcom_summary = validate_gedcom(people, families)
    except ValueError as exc:
        parser.error(str(exc))
    if args.check_gedcom:
        print(f"GEDCOM references OK: {gedcom_summary['people']} people, {gedcom_summary['families']} families, {gedcom_summary['relationships']} parent-child families.")
        for warning in gedcom_summary["warnings"]:
            print(f"Warning: {warning}")
        return
    for warning in gedcom_summary["warnings"]:
        print(f"Warning: {warning}")
    if args.list_branches or args.include_branch:
        root_id = resolve_root_person(people, args.root_name)
        if root_id is None:
            parser.error("--list-branches and --include-branch require a --root-name matching a full person name")
        if args.list_branches:
            print_branch_list(people, families, root_id)
            return
        try:
            people, families = include_family_branches(people, families, root_id, args.include_branch)
        except ValueError as exc:
            parser.error(str(exc))
        print(f"Selected branches: {len(people)} people, {len(families)} family records.")
    if args.exclude_person:
        try:
            people, families = exclude_people(people, families, args.exclude_person)
        except ValueError as exc:
            parser.error(str(exc))
        print(f"Excluded {len(args.exclude_person)} person selector(s); {len(people)} people remain.")
        if not people:
            parser.error("--exclude-person removed every person")
    try:
        result, validation, rendered_families, omitted_families = build_validated_svg(
            people, families, args.title, args.root_name, args.omit_conflicting_families # , args.omit_cross_row_marriages
        )
    except ValueError as exc:
        parser.error(str(exc))
    svg, count, family_count, low, high = result
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "family-tree.svg").write_text(svg, encoding="utf-8")
    print(f"Rendered and validated SVG: {count} people, {family_count} family records, {high-low+1} generations, {validation['relationships']} connectors, {validation['sibling_groups']} sibling groups.")
    if omitted_families:
        print(f"Omitted {len(omitted_families)} conflicting family records; all {len(people)} individual cards remain in the SVG.")


if __name__ == "__main__":
    main()
