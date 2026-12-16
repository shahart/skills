#!/usr/bin/env python3
"""Render a GEDCOM family tree as a large, local SVG chart."""

from __future__ import annotations

import html
import argparse
from datetime import date
from itertools import permutations
import re
import textwrap
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path


DEFAULT_OUT = Path.cwd() / "family-tree-export"
MONTHS = {name: index for index, name in enumerate(("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"), start=1)}
SVG_NS = "http://www.w3.org/2000/svg"
SVG_NAMESPACES = {"svg": SVG_NS}
SEX_COLORS = {"M": ("male", "#e8f1fa"), "F": ("female", "#f7edf2")}
UNSPECIFIED_COLOR = "#fffdf7"


def clean(value: str) -> str:
    return " ".join(value.replace("/", " ").split())


def birth_sort_key(person: dict) -> tuple:
    """Sort known birth dates chronologically; put unknown dates after known ones."""
    value = person.get("birth", "").upper()
    full = re.search(r"\b(\d{1,2})\s+([A-Z]{3})\s+(\d{3,4})\b", value)
    month_year = re.search(r"\b([A-Z]{3})\s+(\d{3,4})\b", value)
    year_only = re.search(r"\b(\d{3,4})\b", value)
    if full and full.group(2) in MONTHS:
        day, month, year = int(full.group(1)), MONTHS[full.group(2)], int(full.group(3))
        return (0, year, month, day, person["name"].casefold())
    if month_year and month_year.group(1) in MONTHS:
        month, year = MONTHS[month_year.group(1)], int(month_year.group(2))
        return (0, year, month, 1, person["name"].casefold())
    if year_only:
        return (0, int(year_only.group(1)), 0, 0, person["name"].casefold())
    return (1, 9999, 12, 31, person["name"].casefold())


def parse_exact_gedcom_date(value: str) -> tuple[int, int | None, int | None] | None:
    """Parse an exact GEDCOM date; skip approximate, ranged, or textual dates."""
    value = value.strip().upper()
    full = re.fullmatch(r"(\d{1,2}) ([A-Z]{3}) (\d{3,4})", value)
    if full and full.group(2) in MONTHS:
        day, month, year = int(full.group(1)), MONTHS[full.group(2)], int(full.group(3))
        try:
            date(year, month, day)
        except ValueError:
            return None
        return year, month, day
    month_year = re.fullmatch(r"([A-Z]{3}) (\d{3,4})", value)
    if month_year and month_year.group(1) in MONTHS:
        return int(month_year.group(2)), MONTHS[month_year.group(1)], None
    year = re.fullmatch(r"\d{3,4}", value)
    if year:
        return int(value), None, None
    return None


def definitely_before(first: tuple[int, int | None, int | None], second: tuple[int, int | None, int | None]) -> bool:
    """Return true only when the available date precision proves the order."""
    first_year, first_month, first_day = first
    second_year, second_month, second_day = second
    if first_year != second_year:
        return first_year < second_year
    if first_month is None or second_month is None or first_day is None or second_day is None:
        return False
    return (first_month, first_day) < (second_month, second_day)


def more_than_year_apart(earlier: tuple[int, int | None, int | None], later: tuple[int, int | None, int | None]) -> bool:
    earlier_year, earlier_month, earlier_day = earlier
    later_year, later_month, later_day = later
    if earlier_year == later_year:
        return False
    if earlier_month is not None and earlier_day is not None and later_month is not None and later_day is not None:
        earlier_date = date(earlier_year, earlier_month, earlier_day)
        later_date = date(later_year, later_month, later_day)
        return (later_date - earlier_date).days > 366
    # With year-only or month-only dates, require a gap of at least two years.
    return later_year - earlier_year >= 2


def parse_gedcom(path: Path):
    people: dict[str, dict] = {}
    families: dict[str, dict] = {}
    record = None
    active_event = None
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^0\s+(@[^ ]+@)\s+(INDI|FAM)\s*$", raw)
        if m:
            record = (m.group(2), m.group(1))
            active_event = None
            if record[0] == "INDI":
                people[record[1]] = {"id": record[1], "name": "", "givn": "", "surn": "", "sex": "", "birth": "", "death": "", "families": [], "parents": []}
            else:
                families[record[1]] = {
                    "spouses": [], "children": [], "divorced": False, "divorce_date": "",
                    "married": False, "marriage_date": "", "marriage_place": "",
                }
            continue
        if not record:
            continue
        level_m = re.match(r"^(\d+)\s+(.*)$", raw)
        if not level_m:
            continue
        level, rest = int(level_m.group(1)), level_m.group(2)
        tag_m = re.match(r"([A-Z0-9_]+)(?:\s+(.*))?$", rest)
        if not tag_m:
            continue
        tag, value = tag_m.group(1), (tag_m.group(2) or "").strip()
        kind, rid = record
        if kind == "INDI":
            person = people[rid]
            if level == 1:
                active_event = tag if tag in {"BIRT", "DEAT"} else None
                if tag == "NAME" and not person["name"]:
                    person["name"] = clean(value)
                elif tag == "SEX":
                    person["sex"] = value.upper()
                elif tag == "FAMS":
                    person["families"].append(value)
                elif tag == "FAMC":
                    person["parents"].append(value)
            elif level == 2 and tag == "GIVN":
                person["givn"] = clean(value)
            elif level == 2 and tag == "SURN":
                person["surn"] = clean(value)
            elif level == 2 and tag == "DATE" and active_event:
                person["birth" if active_event == "BIRT" else "death"] = clean(value)
        else:
            fam = families[rid]
            if level == 1:
                active_event = tag if tag in {"DIV", "MARR"} else None
                if tag == "MARR":
                    fam["married"] = True
                if tag == "DIV":
                    fam["divorced"] = value.upper() != "N"
                if tag in {"HUSB", "WIFE", "CHIL"}:
                    ref = value.strip()
                    if tag in {"HUSB", "WIFE"}:
                        fam["spouses"].append(ref)
                    else:
                        fam["children"].append(ref)
            elif level == 2 and tag == "DATE" and active_event == "DIV":
                fam["divorce_date"] = clean(value)
            elif level == 2 and tag == "DATE" and active_event == "MARR":
                fam["marriage_date"] = clean(value)
            elif level == 2 and tag == "PLAC" and active_event == "MARR":
                fam["marriage_place"] = clean(value)

    for person in people.values():
        if person["givn"] or person["surn"]:
            person["name"] = clean(" ".join(x for x in (person["givn"], person["surn"]) if x))
        person["name"] = person["name"] or "(unnamed)"
    return people, families


def validate_gedcom(people: dict[str, dict], families: dict[str, dict]) -> dict[str, int]:
    """Check GEDCOM family references and individual-to-family links before layout."""
    errors = []
    warnings = []
    for family_id, family in families.items():
        for ref in family["spouses"] + family["children"]:
            if ref not in people:
                errors.append(f"{family_id} references missing person {ref}")
        for label, refs in (("parent", family["spouses"]), ("child", family["children"])):
            seen = set()
            for ref in refs:
                if ref in seen:
                    errors.append(f"{family_id} lists {label} {ref} more than once")
                seen.add(ref)
    for person_id, person in people.items():
        for family_id in person["families"]:
            if family_id not in families:
                errors.append(f"{person_id} FAMS points to missing family {family_id}")
            elif person_id not in families[family_id]["spouses"]:
                warnings.append(f"{person_id} FAMS {family_id} is not listed as a spouse in that family")
        for family_id in person["parents"]:
            if family_id not in families:
                errors.append(f"{person_id} FAMC points to missing family {family_id}")
            elif person_id not in families[family_id]["children"]:
                warnings.append(f"{person_id} FAMC {family_id} is not listed as a child in that family")
        birth = parse_exact_gedcom_date(person.get("birth", ""))
        death = parse_exact_gedcom_date(person.get("death", ""))
        if birth and death and definitely_before(death, birth):
            warnings.append(
                f'{person["name"]} ({person_id}) has a death date before their birth date '
                f'({person.get("death")} before {person.get("birth")})'
            )

    # A child may be born after a parent's death (for example, after the
    # father's death). Warn only when exact dates, or year-only dates, place
    # the birth more than a year later.
    for family_id, family in families.items():
        for parent_id in family["spouses"]:
            if parent_id not in people:
                continue
            parent_death = parse_exact_gedcom_date(people[parent_id].get("death", ""))
            if not parent_death:
                continue
            for child_id in family["children"]:
                if child_id not in people:
                    continue
                child_birth = parse_exact_gedcom_date(people[child_id].get("birth", ""))
                if child_birth and more_than_year_apart(parent_death, child_birth):
                    warnings.append(
                        f'{people[child_id]["name"]} ({child_id}) was born more than a year after '
                        f"parent {people[parent_id]['name']} ({parent_id})'s recorded death "
                        f"in family {family_id} ({people[parent_id].get('death')} before {people[child_id].get('birth')})"
                    )
    if errors:
        raise ValueError("GEDCOM validation failed:\n- " + "\n- ".join(errors))
    return {"people": len(people), "families": len(families), "relationships": sum(bool(f["spouses"] and f["children"]) for f in families.values()), "warnings": warnings}


def build_svg(people: dict[str, dict], families: dict[str, dict], title: str, root_name: str | None) -> str:
    # Center around a requested person where possible, else the most-connected person.
    normalized_root = clean(root_name or "").replace(" ", "").casefold()
    anchor = next((pid for pid, p in people.items() if normalized_root and clean(p["name"]).replace(" ", "").casefold() == normalized_root), None)
    adjacency: dict[str, set[str]] = defaultdict(set)
    parents: dict[str, set[str]] = defaultdict(set)
    children: dict[str, set[str]] = defaultdict(set)
    for family_id, fam in families.items():
        spouses = [p for p in fam["spouses"] if p in people]
        kids = [p for p in fam["children"] if p in people]
        for i, a in enumerate(spouses):
            for b in spouses[i + 1 :]:
                adjacency[a].add(b)
                adjacency[b].add(a)
        for parent in spouses:
            for child in kids:
                adjacency[parent].add(child)
                adjacency[child].add(parent)
                parents[child].add(parent)
                children[parent].add(child)
    sibling_groups: dict[tuple[str, ...], list[str]] = defaultdict(list)
    for pid in people:
        sibling_groups[tuple(sorted(parents[pid])) or (pid,)].append(pid)
    if anchor is None:
        anchor = max(people, key=lambda pid: len(adjacency[pid]))

    generation: dict[str, int] = {anchor: 0}
    # Propagate generation numbers through spouse and parent-child links.
    # Spouses share a generation; children sit one generation below parents.
    for _ in range(len(people) * 3):
        changed = False
        for fam in families.values():
            spouses = [p for p in fam["spouses"] if p in people]
            kids = [p for p in fam["children"] if p in people]
            known = [generation[p] for p in spouses if p in generation]
            if known:
                g = round(sum(known) / len(known))
                for person in spouses:
                    if person not in generation:
                        generation[person] = g
                        changed = True
                for child in kids:
                    if child not in generation:
                        generation[child] = g + 1
                        changed = True
            elif kids:
                known_kids = [generation[p] for p in kids if p in generation]
                if known_kids:
                    g = round(sum(known_kids) / len(known_kids)) - 1
                    for person in spouses:
                        if person not in generation:
                            generation[person] = g
                            changed = True
        if not changed:
            break
    for pid in people:
        generation.setdefault(pid, 0)

    box_w, box_h, gap_x, gap_y = 286, 104, 54, 124
    couple_gap_extra = 180
    layers: dict[int, list[str]] = defaultdict(list)
    for pid, g in generation.items():
        layers[g].append(pid)
    levels = sorted(layers)
    # Barycentric sweeps keep siblings near their parents and keep branches
    # together without needing external graphing libraries.
    generation_layout = {}
    for g in levels:
        layers[g].sort(key=lambda pid: (people[pid]["name"].casefold(), pid))
    for _ in range(5):
        for g in levels[1:]:
            def parent_key(pid):
                vals = [order[p] for p in parents[pid] if p in order]
                parent_group = tuple(sorted(parents[pid]))
                return (sum(vals) / len(vals) if vals else order.get(pid, 0), parent_group, birth_sort_key(people[pid]))
            order = {pid: i for lev in levels for i, pid in enumerate(layers[lev])}
            layers[g].sort(key=parent_key)
        for g in reversed(levels[:-1]):
            order = {pid: i for lev in levels for i, pid in enumerate(layers[lev])}
            def child_key(pid):
                parent_group = tuple(sorted(parents[pid])) or (pid,)
                siblings = sibling_groups[parent_group]
                vals = [order[child] for sibling in siblings for child in children[sibling] if child in order]
                if not vals:
                    vals = [order[sibling] for sibling in siblings if sibling in order]
                return (sum(vals) / len(vals) if vals else order.get(pid, 0), parent_group, birth_sort_key(people[pid]))
            layers[g].sort(key=child_key)

    # Treat connected spouses as a compact layout block, then order those
    # blocks subject to chronological sibling constraints. A local move of a
    # single spouse cannot solve cases where both partners are in sibling sets.
    for g in levels:
        base_order = list(layers[g])
        base_rank = {pid: index for index, pid in enumerate(base_order)}
        row_people = set(base_order)
        spouse_graph: dict[str, set[str]] = {pid: set() for pid in base_order}
        for family in families.values():
            spouses = [pid for pid in family["spouses"] if pid in row_people]
            for index, first in enumerate(spouses):
                for second in spouses[index + 1:]:
                    spouse_graph[first].add(second)
                    spouse_graph[second].add(first)
        child_groups = []
        for family in families.values():
            kids = [pid for pid in family["children"] if pid in row_people]
            if len(kids) > 1:
                child_groups.append(sorted(kids, key=lambda pid: birth_sort_key(people[pid])))

        family_graph = {pid: set(partners) for pid, partners in spouse_graph.items()}
        for group in child_groups:
            for person_id in group:
                family_graph[person_id].update(pid for pid in group if pid != person_id)

        def connected_components(graph: dict[str, set[str]], members: set[str]) -> list[list[str]]:
            result = []
            visited: set[str] = set()
            for person_id in base_order:
                if person_id not in members or person_id in visited:
                    continue
                component = []
                stack = [person_id]
                visited.add(person_id)
                while stack:
                    current = stack.pop()
                    component.append(current)
                    for linked in sorted(graph[current], key=base_rank.__getitem__, reverse=True):
                        if linked in members and linked not in visited:
                            visited.add(linked)
                            stack.append(linked)
                result.append(sorted(component, key=base_rank.__getitem__))
            return result

        blocks: list[list[str]] = []
        for component in connected_components(family_graph, row_people):
            if len(component) <= 8:
                blocks.append(component)
            else:
                # Huge overlapping sibling/marriage networks stay flexible;
                # keep their spouse pairs compact and preserve sibling order
                # with precedence edges instead of freezing the entire row.
                blocks.extend(connected_components(spouse_graph, set(component)))

        block_for = {pid: index for index, block in enumerate(blocks) for pid in block}
        sibling_block_groups = []
        for group in child_groups:
            ordered_group_blocks = []
            for pid in group:
                block_id = block_for[pid]
                if not ordered_group_blocks or ordered_group_blocks[-1] != block_id:
                    ordered_group_blocks.append(block_id)
            if len(ordered_group_blocks) > 1:
                sibling_block_groups.append(ordered_group_blocks)
        block_edges: dict[int, set[int]] = {index: set() for index in range(len(blocks))}
        internal_child_edges: dict[int, set[tuple[str, str]]] = defaultdict(set)
        for group in child_groups:
            for first, second in zip(group, group[1:]):
                first_block, second_block = block_for[first], block_for[second]
                if first_block == second_block:
                    internal_child_edges[first_block].add((first, second))
                else:
                    block_edges[first_block].add(second_block)

        def block_order(block_id: int) -> list[str]:
            members = blocks[block_id]
            constraints = internal_child_edges[block_id]
            if len(members) <= 8:
                best = None
                best_score = None
                edges = [
                    (first, second)
                    for first in members
                    for second in spouse_graph[first]
                    if second in set(members) and base_rank[first] < base_rank[second]
                ]
                for candidate in permutations(members):
                    rank = {pid: index for index, pid in enumerate(candidate)}
                    if any(rank[first] >= rank[second] for first, second in constraints):
                        continue
                    distances = [abs(rank[first] - rank[second]) for first, second in edges]
                    score = (
                        sum(distance != 1 for distance in distances),
                        sum(distances),
                        sum(abs(rank[pid] - members.index(pid)) for pid in members),
                    )
                    if best_score is None or score < best_score:
                        best, best_score = candidate, score
                if best is not None:
                    return list(best)
            # Larger or internally inconsistent spouse groups use a stable
            # topological order that still honors the sibling constraints.
            predecessors = {pid: set() for pid in members}
            for first, second in constraints:
                predecessors[second].add(first)
            result = []
            pending = set(members)
            while pending:
                available = [pid for pid in pending if not (predecessors[pid] & pending)]
                if not available:
                    return members
                selected = min(available, key=base_rank.__getitem__)
                result.append(selected)
                pending.remove(selected)
            return result

        indegree = {index: 0 for index in range(len(blocks))}
        for targets in block_edges.values():
            for target in targets:
                indegree[target] += 1
        ready = [index for index, degree in indegree.items() if degree == 0]
        ordered_blocks = []
        active_group = None
        while ready:
            forced = None
            if active_group is not None:
                group, next_index = active_group
                while next_index < len(group) and group[next_index] in ordered_blocks:
                    next_index += 1
                if next_index < len(group) and group[next_index] in ready:
                    forced = group[next_index]
                else:
                    active_group = None
            selected = forced if forced is not None else min(ready, key=lambda index: (sum(base_rank[pid] for pid in blocks[index]) / len(blocks[index]), index))
            ready.remove(selected)
            ordered_blocks.append(selected)
            if active_group is not None and selected == active_group[0][active_group[1]]:
                group, next_index = active_group
                next_index += 1
                active_group = (group, next_index) if next_index < len(group) else None
            else:
                active_group = next(((group, group.index(selected) + 1) for group in sibling_block_groups if selected in group and group.index(selected) + 1 < len(group)), None)
            for target in block_edges[selected]:
                indegree[target] -= 1
                if indegree[target] == 0:
                    ready.append(target)
        block_members = {block_id: block_order(block_id) for block_id in range(len(blocks))}
        if len(ordered_blocks) == len(blocks):
            layers[g] = [pid for block_id in ordered_blocks for pid in block_members[block_id]]
        else:
            layers[g] = base_order
        generation_layout[g] = {
            "blocks": blocks,
            "child_groups": child_groups,
            "sibling_block_groups": sibling_block_groups,
            "block_edges": block_edges,
            "block_for": block_for,
            "block_members": block_members,
            "base_rank": base_rank,
            "ordered_blocks": list(ordered_blocks),
            "has_couple": {
                block_id: any(spouse_graph.get(pid, set()) & set(members))
                for block_id, members in block_members.items()
            },
        }

    def gap_after(level: int, first: str, second: str) -> float:
        layout = generation_layout[level]
        first_block, second_block = layout["block_for"][first], layout["block_for"][second]
        if first_block != second_block and layout["has_couple"][first_block] and layout["has_couple"][second_block]:
            return gap_x + couple_gap_extra
        return gap_x

    def row_width(level: int) -> float:
        ids = layers[level]
        return len(ids) * box_w + sum(gap_after(level, ids[i], ids[i + 1]) for i in range(len(ids) - 1))

    def row_centers(level: int) -> dict[str, float]:
        ids = layers[level]
        centers = {}
        width = row_width(level)
        canvas_width = max(row_width(row_level) for row_level in levels)
        cursor = (canvas_width - width) / 2
        for index, person_id in enumerate(ids):
            centers[person_id] = cursor + box_w / 2
            cursor += box_w
            if index + 1 < len(ids):
                cursor += gap_after(level, person_id, ids[index + 1])
        return centers

    def reorder_blocks(level: int, priorities: dict[int, tuple[float, str]]) -> None:
        layout = generation_layout[level]
        edges = layout["block_edges"]
        indegree = {block_id: 0 for block_id in range(len(layout["blocks"]))}
        for targets in edges.values():
            for target in targets:
                indegree[target] += 1
        ready = [block_id for block_id, degree in indegree.items() if degree == 0]
        ordered_blocks = []
        active_group = None
        while ready:
            forced = None
            if active_group is not None:
                group, next_index = active_group
                while next_index < len(group) and group[next_index] in ordered_blocks:
                    next_index += 1
                if next_index < len(group) and group[next_index] in ready:
                    forced = group[next_index]
                else:
                    active_group = None
            selected = forced if forced is not None else min(ready, key=lambda block_id: (priorities[block_id], layout["base_rank"][layout["block_members"][block_id][0]], block_id))
            ready.remove(selected)
            ordered_blocks.append(selected)
            if active_group is not None and selected == active_group[0][active_group[1]]:
                group, next_index = active_group
                next_index += 1
                active_group = (group, next_index) if next_index < len(group) else None
            else:
                active_group = next(((group, group.index(selected) + 1) for group in layout["sibling_block_groups"] if selected in group and group.index(selected) + 1 < len(group)), None)
            for target in edges[selected]:
                indegree[target] -= 1
                if indegree[target] == 0:
                    ready.append(target)
        if len(ordered_blocks) == len(layout["blocks"]):
            layout["ordered_blocks"] = ordered_blocks
            layers[level] = [pid for block_id in ordered_blocks for pid in layout["block_members"][block_id]]

    # Revisit each row after spouse blocks are formed. Parent and child centers
    # now guide their ordering together, so children stay underneath their own
    # couple instead of drifting when spouse blocks move.
    for _ in range(6):
        for index, level in enumerate(levels[1:], start=1):
            parent_level = levels[index - 1]
            parent_x = row_centers(parent_level)
            current_x = row_centers(level)
            priorities = {}
            for block_id, members in generation_layout[level]["block_members"].items():
                linked = []
                signatures = set()
                for person_id in members:
                    related = [parent_x[parent] for parent in parents[person_id] if parent in parent_x]
                    if related:
                        linked.append(sum(related) / len(related))
                        signatures.add(tuple(sorted(parents[person_id])))
                target = sum(linked) / len(linked) if linked else sum(current_x[pid] for pid in members) / len(members)
                priorities[block_id] = (target, repr(tuple(sorted(signatures))))
            reorder_blocks(level, priorities)

        for index in range(len(levels) - 2, -1, -1):
            level = levels[index]
            child_level = levels[index + 1]
            child_x = row_centers(child_level)
            current_x = row_centers(level)
            priorities = {}
            for block_id, members in generation_layout[level]["block_members"].items():
                linked = []
                signatures = set()
                for person_id in members:
                    related = [child_x[child] for child in children[person_id] if child in child_x]
                    if related:
                        linked.append(sum(related) / len(related))
                        signatures.add(tuple(sorted(children[person_id])))
                target = sum(linked) / len(linked) if linked else sum(current_x[pid] for pid in members) / len(members)
                priorities[block_id] = (target, repr(tuple(sorted(signatures))))
            reorder_blocks(level, priorities)

    row_for_person = {pid: level_index for level_index, level in enumerate(levels) for pid in layers[level]}

    def block_order_width(level: int, order: list[int]) -> float:
        layout = generation_layout[level]
        width = sum(len(layout["block_members"][block_id]) * box_w for block_id in order)
        width += sum((len(layout["block_members"][block_id]) - 1) * gap_x for block_id in order)
        for left, right in zip(order, order[1:]):
            extra = couple_gap_extra if layout["has_couple"][left] and layout["has_couple"][right] else 0
            width += gap_x + extra
        return width

    def block_order_centers(level: int, order: list[int], canvas_width: float) -> dict[str, float]:
        layout = generation_layout[level]
        cursor = (canvas_width - block_order_width(level, order)) / 2
        centers = {}
        for block_index, block_id in enumerate(order):
            members = layout["block_members"][block_id]
            for person_index, person_id in enumerate(members):
                centers[person_id] = cursor + box_w / 2
                cursor += box_w
                if person_index + 1 < len(members):
                    cursor += gap_x
            if block_index + 1 < len(order):
                next_block = order[block_index + 1]
                extra = couple_gap_extra if layout["has_couple"][block_id] and layout["has_couple"][next_block] else 0
                cursor += gap_x + extra
        return centers

    def valid_block_order(level: int, order: list[int]) -> bool:
        rank = {block_id: index for index, block_id in enumerate(order)}
        return all(rank[first] < rank[second] for first, targets in generation_layout[level]["block_edges"].items() for second in targets)

    def family_alignment_cost(level: int, candidate_order: list[int]) -> tuple[float, float, float, float]:
        candidate_width = block_order_width(level, candidate_order)
        widths = {row_level: row_width(row_level) for row_level in levels}
        widths[level] = candidate_width
        canvas_width = max(widths.values())
        centers = {
            row_level: block_order_centers(
                row_level,
                candidate_order if row_level == level else generation_layout[row_level]["ordered_blocks"],
                canvas_width,
            )
            for row_level in levels
        }
        current_index = levels.index(level)
        offsets = []
        for family in families.values():
            spouses = [pid for pid in family["spouses"] if pid in row_for_person]
            kids = [pid for pid in family["children"] if pid in row_for_person]
            if not spouses or not kids:
                continue
            parent_rows = {row_for_person[pid] for pid in spouses}
            child_rows = {row_for_person[pid] for pid in kids}
            if len(parent_rows) != 1 or len(child_rows) != 1:
                continue
            parent_row, child_row = next(iter(parent_rows)), next(iter(child_rows))
            if child_row != parent_row + 1 or current_index not in {parent_row, child_row}:
                continue
            parent_center = sum(centers[levels[parent_row]][pid] for pid in spouses) / len(spouses)
            child_centers = [centers[levels[child_row]][pid] for pid in kids]
            child_center = (min(child_centers) + max(child_centers)) / 2
            offsets.append(abs(parent_center - child_center))
        rank = {block_id: index for index, block_id in enumerate(candidate_order)}
        sibling_spread = 0
        for group in generation_layout[level]["child_groups"]:
            group_blocks = {generation_layout[level]["block_for"][pid] for pid in group}
            if len(group_blocks) > 1:
                positions = [rank[block_id] for block_id in group_blocks]
                sibling_spread += max(positions) - min(positions) + 1 - len(group_blocks)
        return (
            max(offsets, default=0.0),
            sum(offsets),
            sibling_spread,
            sum(offset * offset for offset in offsets),
        )

    # Minimize the actual parent/child center offsets by moving whole spouse
    # and sibling blocks, subject to the sibling-order precedence graph.
    for _ in range(20):
        changed = False
        for level in levels:
            order = list(generation_layout[level]["ordered_blocks"])
            best_order = order
            best_cost = family_alignment_cost(level, order)
            for source_index, block_id in enumerate(order):
                reduced = order[:source_index] + order[source_index + 1:]
                for insertion_index in range(len(order)):
                    candidate = list(reduced)
                    candidate.insert(insertion_index, block_id)
                    if candidate == order or not valid_block_order(level, candidate):
                        continue
                    candidate_cost = family_alignment_cost(level, candidate)
                    if candidate_cost < best_cost:
                        best_order, best_cost = candidate, candidate_cost
            if best_order != order:
                generation_layout[level]["ordered_blocks"] = best_order
                layers[level] = [pid for block_id in best_order for pid in generation_layout[level]["block_members"][block_id]]
                changed = True
        if not changed:
            break

    margin_x, margin_y, title_h = 100, 100, 95

    def isotonic_fit(values: list[float], weights: list[float]) -> list[float]:
        """Weighted least-squares fit constrained to nondecreasing positions."""
        pools = []
        for index, (value, weight) in enumerate(zip(values, weights)):
            pools.append([index, index + 1, weight, value * weight])
            while len(pools) > 1 and pools[-2][3] / pools[-2][2] > pools[-1][3] / pools[-1][2]:
                right = pools.pop()
                left = pools.pop()
                pools.append([left[0], right[1], left[2] + right[2], left[3] + right[3]])
        fitted = [0.0] * len(values)
        for start, end, weight, weighted_sum in pools:
            fitted[start:end] = [weighted_sum / weight] * (end - start)
        return fitted

    base_centers = {level: row_centers(level) for level in levels}
    laid_out: dict[int, dict[str, float]] = {}
    root_index = levels.index(0) if 0 in levels else len(levels) // 2

    def place_row(level: int, targets: dict[str, list[float]]) -> dict[str, float]:
        layout = generation_layout[level]
        order = layout["ordered_blocks"]
        widths = {
            block_id: len(layout["block_members"][block_id]) * box_w
            + max(0, len(layout["block_members"][block_id]) - 1) * gap_x
            for block_id in order
        }
        cumulative = [0.0]
        for first, second in zip(order, order[1:]):
            external_gap = gap_x + (
                couple_gap_extra
                if layout["has_couple"][first] and layout["has_couple"][second]
                else 0
            )
            cumulative.append(cumulative[-1] + widths[first] / 2 + external_gap + widths[second] / 2)

        desired = []
        weights = []
        for block_id in order:
            members = layout["block_members"][block_id]
            linked_targets = [value for pid in members for value in targets.get(pid, [])]
            if linked_targets:
                desired.append(sum(linked_targets) / len(linked_targets))
                weights.append(float(len(linked_targets)))
            else:
                desired.append(sum(base_centers[level][pid] for pid in members) / len(members))
                weights.append(1.0)
        fitted = isotonic_fit([target - offset for target, offset in zip(desired, cumulative)], weights)
        centers = [value + offset for value, offset in zip(fitted, cumulative)]
        result = {}
        for block_id, center in zip(order, centers):
            members = layout["block_members"][block_id]
            x = center - widths[block_id] / 2
            for member_index, pid in enumerate(members):
                result[pid] = x + box_w / 2
                x += box_w
                if member_index + 1 < len(members):
                    x += gap_x
        return result

    laid_out = {level: base_centers[level] for level in levels}
    # Family alignment depends on both rows: children should sit under their
    # parents, while parent couples should sit over their child groups. Repeat
    # the constrained row placement so those two goals can settle together.
    for _ in range(16):
        for row_index in range(1, len(levels)):
            parent_level, level = levels[row_index - 1], levels[row_index]
            targets: dict[str, list[float]] = defaultdict(list)
            parent_centers = laid_out[parent_level]
            for family in families.values():
                spouses = [pid for pid in family["spouses"] if pid in parent_centers]
                kids = [pid for pid in family["children"] if pid in generation_layout[level]["block_for"]]
                if not spouses or not kids:
                    continue
                parent_center = sum(parent_centers[pid] for pid in spouses) / len(spouses)
                for child in kids:
                    targets[child].append(parent_center)
            laid_out[level] = place_row(level, targets)

        for row_index in range(len(levels) - 2, -1, -1):
            level, child_level = levels[row_index], levels[row_index + 1]
            targets = defaultdict(list)
            child_centers = laid_out[child_level]
            for family in families.values():
                spouses = [pid for pid in family["spouses"] if pid in generation_layout[level]["block_for"]]
                kids = [pid for pid in family["children"] if pid in child_centers]
                if not spouses or not kids:
                    continue
                family_center = (min(child_centers[pid] for pid in kids) + max(child_centers[pid] for pid in kids)) / 2
                for spouse in spouses:
                    targets[spouse].append(family_center)
            laid_out[level] = place_row(level, targets)

    min_x = min(laid_out[level][pid] - box_w / 2 for level in levels for pid in layers[level])
    max_x = max(laid_out[level][pid] + box_w / 2 for level in levels for pid in layers[level])
    shift_x = margin_x - min_x
    width = max_x - min_x + 2 * margin_x
    height = 2 * margin_y + title_h + len(levels) * box_h + (len(levels) - 1) * gap_y
    positions: dict[str, tuple[float, float]] = {}
    for row, g in enumerate(levels):
        y = margin_y + title_h + row * (box_h + gap_y)
        for pid in layers[g]:
            positions[pid] = (laid_out[g][pid] - box_w / 2 + shift_x, y)

    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width / 96:.2f}in" height="{height / 96:.2f}in" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#fbfaf6"/>',
        '<style>text{font-family:Arial,"Noto Sans Hebrew",sans-serif;fill:#15263d}.name{font-size:24px;font-weight:600}.dates{font-size:16px;fill:#53657a}.gen{font-size:16px;font-weight:700;letter-spacing:1px;fill:#a57c38}.title{font-size:34px;font-weight:700}.sub,.legend{font-size:16px;fill:#53657a}.person-card{stroke:#344c68;stroke-width:2.5}.sex-male{fill:#e8f1fa}.sex-female{fill:#f7edf2}.sex-unspecified{fill:#fffdf7}.connector-underlay{fill:none;stroke:#fbfaf6;stroke-width:7;stroke-linecap:round;stroke-linejoin:round}.connector{fill:none;stroke:#718197;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}.divorced-union{stroke-dasharray:7 5}.family-event-label{font-size:13px;fill:#53657a;paint-order:stroke;stroke:#fbfaf6;stroke-width:5px;stroke-linejoin:round}.hub{fill:#718197;stroke:#fbfaf6;stroke-width:2}.childless-marker{fill:#fbfaf6;stroke:#718197;stroke-width:2.5}</style>',
        f'<text class="title" x="{width/2}" y="50" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">{html.escape(title)}</text>',
        f'<text class="sub" x="{width/2}" y="78" text-anchor="middle">{len(people)} people · {len(families)} family records</text>',
    ]
    legend = (("M", "Male"), ("F", "Female"), ("", "Unspecified"))
    legend_x = width / 2 - 225
    for index, (sex, label) in enumerate(legend):
        card_class, color = SEX_COLORS.get(sex, ("unspecified", UNSPECIFIED_COLOR))
        x = legend_x + index * 150
        out.append(f'<rect x="{x}" y="111" width="20" height="20" rx="5" class="sex-{card_class}" stroke="#344c68" stroke-width="1.5"/>')
        out.append(f'<text class="legend" x="{x+137}" y="127" text-anchor="end" direction="ltr">{label}</text>')
    for row, g in enumerate(levels):
        y = margin_y + title_h + row * (box_h + gap_y)
        label = "Ancestors" if g < 0 else ("Descendants" if g > 0 else "Home generation")
        out.append(f'<text class="gen" x="{margin_x}" y="{y-17}">{html.escape(label)} · {abs(g)}</text>')

    # Give each family in a generation gap its own routing lanes. This keeps
    # overlapping buses from looking like one long, incorrect parent-child link.
    routeable = []
    for family_id, fam in families.items():
        spouse_ids = [p for p in fam["spouses"] if p in positions]
        kid_ids = [p for p in fam["children"] if p in positions]
        if not spouse_ids or not kid_ids:
            continue
        parent_y = positions[spouse_ids[0]][1]
        child_y = min(positions[p][1] for p in kid_ids)
        if child_y <= parent_y:
            continue
        centers = [positions[p][0] + box_w / 2 for p in spouse_ids]
        parent_center = sum(centers) / len(centers)
        child_centers = [positions[p][0] + box_w / 2 for p in kid_ids]
        child_center = (min(child_centers) + max(child_centers)) / 2
        routeable.append({
            "family_id": family_id,
            "spouses": spouse_ids,
            "kids": kid_ids,
            "parent_y": parent_y,
            "child_y": child_y,
            "parent_centers": centers,
            "parent_center": parent_center,
            "child_centers": child_centers,
            "child_center": child_center,
        })

    by_generation_gap: dict[tuple[float, float], list[dict]] = defaultdict(list)
    for route in routeable:
        by_generation_gap[(route["parent_y"], route["child_y"])].append(route)

    def append_connector_path(path_data: str, role: str, person_ref: str | None = None, connector_class: str = ""):
        out.append(f'<path class="connector-underlay" d="{path_data}"/>')
        person_attr = f' data-person-ref="{html.escape(person_ref, quote=True)}"' if person_ref else ""
        class_attr = f" {connector_class}" if connector_class else ""
        out.append(f'<path class="connector{class_attr}" data-role="{role}"{person_attr} d="{path_data}"/>')

    # Mark documented marriages without children with a hollow union marker;
    # childlessness is conveyed visually without making a real-world claim.
    for family_id, family in families.items():
        spouse_ids = [pid for pid in family["spouses"] if pid in positions]
        if len(spouse_ids) < 2 or family["children"] or not family.get("married"):
            continue
        spouse_rows = {positions[pid][1] for pid in spouse_ids}
        if len(spouse_rows) != 1:
            continue
        spouse_y = positions[spouse_ids[0]][1]
        spouse_centers = [positions[pid][0] + box_w / 2 for pid in spouse_ids]
        union_center = sum(spouse_centers) / len(spouse_centers)
        lane_y = spouse_y + box_h + 34
        out.append(
            f'<g data-family-ref="{html.escape(family_id, quote=True)}" data-childless="true">'
        )
        for spouse_id, center in zip(spouse_ids, spouse_centers):
            append_connector_path(f'M {center} {spouse_y+box_h} V {lane_y}', "spouse-stem", spouse_id)
        append_connector_path(
            f'M {min(spouse_centers)} {lane_y} H {max(spouse_centers)}',
            "spouse-bar",
            connector_class="divorced-union" if family.get("divorced") else "",
        )
        marriage_details = [value for value in (family.get("marriage_date", ""), family.get("marriage_place", "")) if value]
        marriage_label = "Married" + (" · " + " · ".join(marriage_details) if marriage_details else "")
        for line, (role, label) in enumerate((("marriage-label", marriage_label),)):
            out.append(
                f'<text class="family-event-label" data-role="{role}" data-family-ref="{html.escape(family_id, quote=True)}" '
                f'x="{union_center + 9}" y="{lane_y + 15}" text-anchor="start">{html.escape(label)}</text>'
            )
        if family.get("divorced"):
            divorce_date = family.get("divorce_date", "")
            label = "Divorced" + (f" · {divorce_date}" if divorce_date else "")
            out.append(
                f'<text class="family-event-label" data-role="divorce-label" data-family-ref="{html.escape(family_id, quote=True)}" '
                f'x="{union_center + 9}" y="{lane_y + 30}" text-anchor="start">{html.escape(label)}</text>'
            )
        out.append(f'<circle class="childless-marker" data-role="childless-marker" cx="{union_center}" cy="{lane_y}" r="8"/>')
        out.append(f'<circle class="hub" cx="{union_center}" cy="{lane_y}" r="5"/>')
        out.append('</g>')

    for (parent_y, child_y), gap_routes in by_generation_gap.items():
        gap_routes.sort(key=lambda route: (route["parent_center"], route["child_center"], route["family_id"]))
        gap_h = child_y - (parent_y + box_h)
        usable = max(0.0, gap_h - 16.0)
        for lane_index, route in enumerate(gap_routes):
            fraction = (lane_index + 1) / (len(gap_routes) + 1)
            inset = 8.0 + usable * 0.35 * fraction
            parent_lane_y = parent_y + box_h + inset
            child_lane_y = child_y - inset
            family_id = route["family_id"]
            out.append(
                f'<g data-family-ref="{html.escape(family_id, quote=True)}" '
                f'data-parent-lane="{parent_lane_y}" data-child-lane="{child_lane_y}">'
            )
            for parent_id, cx in zip(route["spouses"], route["parent_centers"]):
                append_connector_path(
                    f'M {cx} {parent_y+box_h} V {parent_lane_y}',
                    "parent-stem",
                    parent_id,
                )
            append_connector_path(
                f'M {min(route["parent_centers"])} {parent_lane_y} H {max(route["parent_centers"])}',
                "spouse-bar",
                connector_class="divorced-union" if families[family_id].get("divorced") else "",
            )
            family = families[family_id]
            labels: list[str] = []
            marriage_date = family.get("marriage_date", "")
            marriage_place = family.get("marriage_place", "")
            if marriage_date or marriage_place:
                labels.append("Married · " + " · ".join(value for value in (marriage_date, marriage_place) if value))
            if family.get("divorced"):
                divorce_date = family.get("divorce_date", "")
                labels.append("Divorced" + (f" · {divorce_date}" if divorce_date else ""))
            label_line = 0
            for label in labels:
                for wrapped in textwrap.wrap(label, width=36, break_long_words=True, break_on_hyphens=False):
                    y = parent_lane_y + 15 + label_line * 15
                    role = "divorce-label" if label.startswith("Divorced") else "marriage-label"
                    out.append(
                        f'<text class="family-event-label" data-role="{role}" data-family-ref="{html.escape(family_id, quote=True)}" '
                        f'x="{route["parent_center"] + 9}" y="{y}" text-anchor="start" direction="auto" unicode-bidi="plaintext">'
                        f'{html.escape(wrapped)}</text>'
                    )
                    label_line += 1
            append_connector_path(
                f'M {route["parent_center"]} {parent_lane_y} V {child_lane_y} H {route["child_center"]}',
                "family-link",
            )
            append_connector_path(
                f'M {min(route["child_centers"])} {child_lane_y} H {max(route["child_centers"])}',
                "child-bar",
            )
            for child_id, cx in zip(route["kids"], route["child_centers"]):
                append_connector_path(
                    f'M {cx} {child_lane_y} V {child_y}',
                    "child-stem",
                    child_id,
                )
            out.append(f'<circle class="hub" cx="{route["parent_center"]}" cy="{parent_lane_y}" r="5"/>')
            out.append(f'<circle class="hub" cx="{route["child_center"]}" cy="{child_lane_y}" r="5"/>')
            out.append('</g>')

    for g in levels:
        for pid in layers[g]:
            person = people[pid]
            x, y = positions[pid]
            sex = person.get("sex", "").upper()
            card_class, _ = SEX_COLORS.get(sex, ("unspecified", UNSPECIFIED_COLOR))
            out.append(f'<rect data-person-ref="{html.escape(pid, quote=True)}" data-sex="{html.escape(sex, quote=True)}" class="person-card sex-{card_class}" x="{x}" y="{y}" width="{box_w}" height="{box_h}" rx="15"/>')
            name = html.escape(person["name"])
            out.append(f'<text class="name" x="{x+box_w/2}" y="{y+42}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">{name}</text>')
            dates = []
            if person["birth"]:
                dates.append("נ׳ " + person["birth"])
            if person["death"]:
                dates.append("נפ׳ " + person["death"])
            if dates:
                out.append(f'<text class="dates" x="{x+box_w/2}" y="{y+76}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">{html.escape(" · ".join(dates))}</text>')
    out.append('</svg>')
    return "\n".join(out), len(people), len(families), min(levels), max(levels)


def validate_svg(people: dict[str, dict], families: dict[str, dict], svg_text: str) -> dict[str, int]:
    """Validate generated SVG structure, person coverage, relationships, bounds, and sibling order."""
    try:
        root = ET.fromstring(svg_text)
    except ET.ParseError as exc:
        raise ValueError(f"generated SVG is not well-formed XML: {exc}") from exc
    if root.tag != f"{{{SVG_NS}}}svg":
        raise ValueError("generated document root is not an SVG element")

    view_box = root.get("viewBox", "").split()
    if len(view_box) != 4:
        raise ValueError("SVG viewBox must contain four numbers")
    min_x, min_y, canvas_w, canvas_h = map(float, view_box)
    if canvas_w <= 0 or canvas_h <= 0:
        raise ValueError("SVG canvas dimensions must be positive")

    rects = root.findall(".//svg:rect[@data-person-ref]", SVG_NAMESPACES)
    refs = [rect.get("data-person-ref", "") for rect in rects]
    if len(refs) != len(people) or len(set(refs)) != len(refs) or set(refs) != set(people):
        raise ValueError("SVG person cards do not match GEDCOM individual records exactly once")

    for rect in rects:
        ref = rect.get("data-person-ref", "")
        sex = people[ref].get("sex", "").upper()
        card_class, _ = SEX_COLORS.get(sex, ("unspecified", UNSPECIFIED_COLOR))
        if rect.get("data-sex", "") != sex or f"sex-{card_class}" not in rect.get("class", "").split():
            raise ValueError(f"person card {ref} has an incorrect sex color")

    positions: dict[str, tuple[float, float]] = {}
    dimensions: dict[str, tuple[float, float, float, float]] = {}
    for rect in rects:
        ref = rect.get("data-person-ref", "")
        x, y = float(rect.get("x", "nan")), float(rect.get("y", "nan"))
        width, height = float(rect.get("width", "nan")), float(rect.get("height", "nan"))
        if not all(map(lambda n: n == n and abs(n) != float("inf"), (x, y, width, height))):
            raise ValueError(f"person card {ref} has invalid geometry")
        if x < min_x or y < min_y or x + width > min_x + canvas_w or y + height > min_y + canvas_h:
            raise ValueError(f"person card {ref} falls outside the SVG canvas")
        positions[ref] = (x, y)
        dimensions[ref] = (x, y, width, height)

    for family_id, family in families.items():
        missing = (set(family["spouses"]) | set(family["children"])) - set(people)
        if missing:
            raise ValueError(f"family {family_id} references missing people")

    connector_groups = [
        group for group in root.findall(".//svg:g[@data-family-ref]", SVG_NAMESPACES)
        if group.get("data-childless") != "true"
    ]
    connector_refs = [group.get("data-family-ref", "") for group in connector_groups]
    childless_groups = root.findall(".//svg:g[@data-family-ref][@data-childless='true']", SVG_NAMESPACES)
    childless_refs = [group.get("data-family-ref", "") for group in childless_groups]
    expected_childless = {
        family_id
        for family_id, family in families.items()
        if len(family["spouses"]) >= 2 and not family["children"] and family.get("married")
    }
    if len(childless_refs) != len(set(childless_refs)) or set(childless_refs) != expected_childless:
        raise ValueError("SVG childless-marriage markers do not match documented childless marriages")
    for group in childless_groups:
        markers = [node for node in group.findall(".//svg:circle", SVG_NAMESPACES) if node.get("data-role") == "childless-marker"]
        if len(markers) != 1:
            raise ValueError(f"childless marriage {group.get('data-family-ref')} is missing its visual marker")

    expected_connectors = set()
    for family_id, family in families.items():
        spouses, kids = family["spouses"], family["children"]
        if spouses and kids:
            spouse_rows = {positions[spouse][1] for spouse in spouses}
            child_rows = {positions[kid][1] for kid in kids}
            if len(spouse_rows) != 1 or len(child_rows) != 1:
                def describe(refs):
                    return ", ".join(f'{people[ref]["name"]} ({ref}) at y={positions[ref][1]:g}' for ref in refs)
                raise ValueError(
                    f"family {family_id} cannot be laid out: parents or siblings are split across generation rows. "
                    f"Parents: {describe(spouses)}. Children: {describe(kids)}. "
                    "This means the same person graph implies conflicting generations, often because of a mistaken family link or a pedigree loop. "
                    "Check these people and their FAMS/FAMC records in the GEDCOM."
                )
        if spouses and kids and min(positions[kid][1] for kid in kids) > positions[spouses[0]][1]:
            expected_connectors.add(family_id)
    if len(connector_refs) != len(set(connector_refs)) or set(connector_refs) != expected_connectors:
        raise ValueError("SVG family connectors do not match the rendered parent-child relationships")

    groups_by_ref = {group.get("data-family-ref"): group for group in connector_groups}
    lanes_by_gap: dict[tuple[float, float], set[tuple[float, float]]] = defaultdict(set)

    def vertical_path_matches(path_data: str, expected_x: float, expected_start_y: float, expected_end_y: float) -> bool:
        match = re.fullmatch(r"M\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+V\s+([-+\d.eE]+)", path_data)
        if not match:
            return False
        actual = tuple(map(float, match.groups()))
        expected = (expected_x, expected_start_y, expected_end_y)
        return all(abs(a - b) <= 1e-6 for a, b in zip(actual, expected))

    for family_id in expected_connectors:
        family = families[family_id]
        group = groups_by_ref[family_id]
        actual_parents = [path.get("data-person-ref") for path in group.findall("svg:path[@data-role='parent-stem']", SVG_NAMESPACES)]
        actual_children = [path.get("data-person-ref") for path in group.findall("svg:path[@data-role='child-stem']", SVG_NAMESPACES)]
        if set(actual_parents) != set(family["spouses"]) or len(actual_parents) != len(family["spouses"]):
            raise ValueError(f"family {family_id} connector does not attach to every recorded parent")
        if set(actual_children) != set(family["children"]) or len(actual_children) != len(family["children"]):
            raise ValueError(f"family {family_id} connector does not attach to every recorded child")
        parent_lane_y = float(group.get("data-parent-lane", "nan"))
        child_lane_y = float(group.get("data-child-lane", "nan"))
        for path in group.findall("svg:path[@data-role='parent-stem']", SVG_NAMESPACES):
            ref = path.get("data-person-ref", "")
            x, y, width, height = dimensions[ref]
            if not vertical_path_matches(path.get("d", ""), x + width/2, y + height, parent_lane_y):
                raise ValueError(f"family {family_id} parent stem misses person card {ref}")
        for path in group.findall("svg:path[@data-role='child-stem']", SVG_NAMESPACES):
            ref = path.get("data-person-ref", "")
            x, y, width, _ = dimensions[ref]
            if not vertical_path_matches(path.get("d", ""), x + width/2, child_lane_y, y):
                raise ValueError(f"family {family_id} child stem misses person card {ref}")
        gap = (positions[family["spouses"][0]][1], min(positions[kid][1] for kid in family["children"]))
        lane = (parent_lane_y, child_lane_y)
        if lane in lanes_by_gap[gap]:
            raise ValueError("multiple family connectors share the same routing lanes")
        lanes_by_gap[gap].add(lane)

    checked_sibling_groups = 0
    for family_id, family in families.items():
        kids = family["children"]
        if len(kids) < 2:
            continue
        actual = sorted(kids, key=lambda pid: positions[pid][0])
        expected = sorted(kids, key=lambda pid: birth_sort_key(people[pid]))
        if actual != expected:
            raise ValueError(f"siblings in family {family_id} are not ordered oldest to youngest from left to right")
        checked_sibling_groups += 1

    return {
        "people": len(refs),
        "relationships": len(connector_refs),
        "sibling_groups": checked_sibling_groups,
    }


def main():
    parser = argparse.ArgumentParser(description="Render a GEDCOM family tree as a large vector SVG.")
    parser.add_argument("gedcom", nargs="?", type=Path, help="GEDCOM file; defaults to the newest .ged file in ~/Downloads")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUT, help=f"output folder (default: {DEFAULT_OUT})")
    parser.add_argument("--title", default="Family Tree · אילן יוחסין", help="chart title")
    parser.add_argument("--root-name", help="name of the person to center the generations around")
    parser.add_argument("--check-gedcom", action="store_true", help="validate GEDCOM family references without rendering")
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
    svg, count, family_count, low, high = build_svg(people, families, args.title, args.root_name)
    validation = validate_svg(people, families, svg)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "family-tree.svg").write_text(svg, encoding="utf-8")
    print(f"Rendered and validated SVG: {count} people, {family_count} family records, {high-low+1} generations, {validation['relationships']} connectors, {validation['sibling_groups']} sibling groups.")


if __name__ == "__main__":
    main()
