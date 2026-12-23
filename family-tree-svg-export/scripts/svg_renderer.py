from __future__ import annotations

from collections import defaultdict
import html
import re
import textwrap
import xml.etree.ElementTree as ET

from constants import SEX_COLORS, SVG_NAMESPACES, SVG_NS, UNSPECIFIED_COLOR
from gedcom import birth_sort_key
from layout import compute_layout


def build_svg(people: dict[str, dict], families: dict[str, dict], title: str, root_name: str | None, omit_cross_row_marriages: bool = False) -> str:
    positions, layers, levels, box_w, box_h, gap_y, margin_x, margin_y, title_h, width, height = compute_layout(people, families, root_name)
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
    def generation_label(g: int) -> str:
        if g == 0:
            return "Home generation"
        n = abs(g)
        if g > 0:
            if n == 1:
                name = "Children"
            elif n == 2:
                name = "Grandchildren"
            else:
                name = "Great-" * (n - 2) + "grandchildren"
        else:
            if n == 1:
                name = "Parents"
            elif n == 2:
                name = "Grandparents"
            else:
                name = "Great-" * (n - 2) + "grandparents"
        return f"{name} · {n}"

    for row, g in enumerate(levels):
        y = margin_y + title_h + row * (box_h + gap_y)
        out.append(f'<text class="gen" x="{margin_x}" y="{y-17}">{html.escape(generation_label(g))}</text>')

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
        if len(spouse_ids) < 2 or family["children"] or family.get("excluded_children") or family.get("excluded_spouse") or not family.get("married"):
            continue
        spouse_rows = {positions[pid][1] for pid in spouse_ids}
        if len(spouse_rows) != 1:
            if omit_cross_row_marriages:
                print(f"Warning: omitted cross-row marriage markers for family {family_id}; spouses are on different generation rows.")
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
            connector_class="divorced-union" if family.get("divorced") and not family.get("excluded_spouse") else "",
        )
        marriage_details = [value for value in (family.get("marriage_date", ""), family.get("marriage_place", "")) if value]
        marriage_label = "Married" + (" · " + " · ".join(marriage_details) if marriage_details else "")
        for line, (role, label) in enumerate((("marriage-label", marriage_label),)):
            out.append(
                f'<text class="family-event-label" data-role="{role}" data-family-ref="{html.escape(family_id, quote=True)}" '
                f'x="{union_center + 9}" y="{lane_y + 15}" text-anchor="start">{html.escape(label)}</text>'
            )
        if family.get("divorced") and not family.get("excluded_spouse"):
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
                connector_class="divorced-union" if families[family_id].get("divorced") and not families[family_id].get("excluded_spouse") else "",
            )
            family = families[family_id]
            labels: list[str] = []
            marriage_date = family.get("marriage_date", "")
            marriage_place = family.get("marriage_place", "")
            if (marriage_date or marriage_place) and not family.get("excluded_spouse"):
                labels.append("Married · " + " · ".join(value for value in (marriage_date, marriage_place) if value))
            if family.get("divorced") and not family.get("excluded_spouse"):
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


def validate_svg(people: dict[str, dict], families: dict[str, dict], svg_text: str, omit_cross_row_marriages: bool = False) -> dict[str, int]:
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
    def childless_marker_expected(family_id: str, family: dict) -> bool:
        if len(family["spouses"]) < 2 or family["children"] or not family.get("married"):
            return False
        if family.get("excluded_children") or family.get("excluded_spouse"):
            return False
        if not omit_cross_row_marriages:
            return True
        spouse_rows = {positions[spouse][1] for spouse in family["spouses"] if spouse in positions}
        return len(spouse_rows) == 1

    expected_childless = {
        family_id
        for family_id, family in families.items()
        if childless_marker_expected(family_id, family)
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


