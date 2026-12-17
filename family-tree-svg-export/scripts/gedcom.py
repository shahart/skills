from __future__ import annotations

from collections import defaultdict
from datetime import date
import re
from pathlib import Path

MONTHS = {name: index for index, name in enumerate(("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"), start=1)}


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


def resolve_root_person(people: dict[str, dict], root_name: str | None) -> str | None:
    normalized_root = clean(root_name or "").replace(" ", "").casefold()
    return next(
        (pid for pid, person in people.items()
         if normalized_root and clean(person["name"]).replace(" ", "").casefold() == normalized_root),
        None,
    )


def exclude_people(people: dict[str, dict], families: dict[str, dict], names: list[str]):
    """Remove named individual cards while retaining their other relatives."""
    excluded = set()
    for requested in names:
        query = clean(requested).replace(" ", "").casefold()
        exact = [pid for pid, person in people.items() if clean(person["name"]).replace(" ", "").casefold() == query]
        matches = exact or [
            pid for pid, person in people.items()
            if query in clean(person["name"]).replace(" ", "").casefold()
        ]
        if not matches:
            raise ValueError(f"no person matches --exclude-person {requested!r}")
        if len(matches) > 1:
            labels = ", ".join(f'{people[pid]["name"]} ({pid})' for pid in matches)
            raise ValueError(f"--exclude-person {requested!r} is ambiguous: {labels}; use a more specific name")
        excluded.add(matches[0])

    remaining_people = {pid: person for pid, person in people.items() if pid not in excluded}
    remaining_families = {}
    for family_id, original in families.items():
        family = {**original}
        family["spouses"] = [pid for pid in original["spouses"] if pid in remaining_people]
        family["children"] = [pid for pid in original["children"] if pid in remaining_people]
        family["excluded_children"] = any(pid in excluded for pid in original["children"])
        family["excluded_spouse"] = any(pid in excluded for pid in original["spouses"])
        if family["spouses"] or family["children"]:
            remaining_families[family_id] = family
    return remaining_people, remaining_families


def available_branches(people: dict[str, dict], families: dict[str, dict], root_id: str) -> list[tuple[str, str]]:
    branches = []
    parent_families = [
        (family_id, family) for family_id, family in families.items()
        if root_id in family["children"]
    ]
    for _, family in parent_families:
        for parent_id in family["spouses"]:
            if parent_id not in people:
                continue
            person = people[parent_id]
            side = "father" if person.get("sex") == "M" else "mother" if person.get("sex") == "F" else "parent"
            branches.append((f"ancestor:{parent_id}", f"{side} line: {person['name']} [{parent_id}]") )

    sibling_ids = {
        child_id for _, family in parent_families for child_id in family["children"]
        if child_id != root_id and child_id in people
    }
    if sibling_ids:
        sibling_names = ", ".join(people[pid]["name"] for pid in sorted(sibling_ids, key=lambda pid: people[pid]["name"].casefold()))
        branches.append(("siblings", f"sibling family ({len(sibling_ids)} siblings): {sibling_names}"))

    root_families = [
        (family_id, family) for family_id, family in families.items()
        if root_id in family["spouses"]
    ]
    descendant_ids = []
    root_spouse_ids = set()
    for _, family in root_families:
        root_spouse_ids.update(pid for pid in family["spouses"] if pid != root_id and pid in people)
        descendant_ids.extend(pid for pid in family["children"] if pid in people)
    for child_id in dict.fromkeys(descendant_ids):
        person = people[child_id]
        child_families = [family for family in families.values() if child_id in family["spouses"]]
        spouse_ids = list(dict.fromkeys(
            spouse_id for family in child_families for spouse_id in family["spouses"]
            if spouse_id != child_id and spouse_id in people
        ))
        child_count = sum(len(family["children"]) for family in child_families)
        details = []
        if spouse_ids:
            details.append("spouse " + ", ".join(people[pid]["name"] for pid in spouse_ids))
        details.append(f"{child_count} child" + ("ren" if child_count != 1 else "") + " in recorded families")
        branches.append((f"descendant:{child_id}", f"descendants through {person['name']} [{child_id}] ({'; '.join(details)})"))

    for spouse_id in sorted(root_spouse_ids, key=lambda pid: people[pid]["name"].casefold()):
        branches.append((f"spouse-ancestor:{spouse_id}", f"spouse ancestors: {people[spouse_id]['name']} [{spouse_id}]") )
    branches.append(("all", "all listed branches: root's family, each ancestor side, and spouse ancestor side(s)"))
    return branches


def include_family_branches(
    people: dict[str, dict], families: dict[str, dict], root_id: str, branches: list[str]
) -> tuple[dict[str, dict], dict[str, dict]]:
    """Include selected lineages; attached in-laws are included without expanding their kin."""
    choices = dict(available_branches(people, families, root_id))
    invalid = set(branches) - set(choices)
    if invalid:
        raise ValueError(f"unknown branch selector(s): {', '.join(sorted(invalid))}")
    selected_tokens = set(choices) - {"all"} if "all" in branches else set(branches)
    selected_people = {root_id}
    selected_families: set[str] = set()
    descendant_seeds: set[str] = set()

    def add_ancestors(person_id: str) -> None:
        pending = [person_id]
        visited = set()
        while pending:
            current = pending.pop()
            if current in visited:
                continue
            visited.add(current)
            selected_people.add(current)
            for family_id, family in families.items():
                if current not in family["children"]:
                    continue
                selected_families.add(family_id)
                for parent_id in family["spouses"]:
                    if parent_id in people:
                        selected_people.add(parent_id)
                        pending.append(parent_id)

    if "siblings" in selected_tokens:
        for family_id, family in families.items():
            if root_id not in family["children"]:
                continue
            selected_families.add(family_id)
            selected_people.update(pid for pid in family["spouses"] + family["children"] if pid in people)
            descendant_seeds.update(pid for pid in family["children"] if pid in people)

    for token in selected_tokens:
        if token.startswith("ancestor:"):
            parent_id = token.split(":", 1)[1]
            for family_id, family in families.items():
                if root_id in family["children"] and parent_id in family["spouses"]:
                    selected_families.add(family_id)
                    selected_people.update(pid for pid in family["spouses"] + [root_id] if pid in people)
            add_ancestors(parent_id)
        elif token.startswith("descendant:"):
            child_id = token.split(":", 1)[1]
            selected_people.add(child_id)
            descendant_seeds.add(child_id)
            for family_id, family in families.items():
                if root_id in family["spouses"] and child_id in family["children"]:
                    selected_families.add(family_id)
                    selected_people.update(pid for pid in family["spouses"] if pid in people)
        elif token.startswith("spouse-ancestor:"):
            spouse_id = token.split(":", 1)[1]
            selected_people.update((root_id, spouse_id))
            for family_id, family in families.items():
                if root_id in family["spouses"] and spouse_id in family["spouses"]:
                    selected_families.add(family_id)
            add_ancestors(spouse_id)

    # Follow only descendants of selected bloodline people. Spouses are kept
    # to complete their family records but are never queued for ancestry/sibling expansion.
    pending = list(descendant_seeds)
    visited = set()
    while pending:
        current = pending.pop()
        if current in visited:
            continue
        visited.add(current)
        for family_id, family in families.items():
            if current not in family["spouses"]:
                continue
            selected_families.add(family_id)
            selected_people.update(pid for pid in family["spouses"] if pid in people)
            for child_id in family["children"]:
                if child_id in people:
                    selected_people.add(child_id)
                    pending.append(child_id)

    filtered_families = {}
    for family_id in sorted(selected_families):
        family = dict(families[family_id])
        family["spouses"] = [pid for pid in family["spouses"] if pid in selected_people]
        family["children"] = [pid for pid in family["children"] if pid in selected_people]
        if families[family_id]["children"] and not family["children"]:
            family["married"] = False
        filtered_families[family_id] = family

    # GEDCOM exports can store multiple FAM records for the same couple, for
    # example an earlier union with children and a later remarriage. In this
    # filtered family view, show one current union and retain all their children.
    unions: dict[tuple[str, ...], list[str]] = defaultdict(list)
    for family_id, family in filtered_families.items():
        key = tuple(sorted(family["spouses"]))
        if len(key) >= 2:
            unions[key].append(family_id)
    for family_ids in unions.values():
        if len(family_ids) < 2:
            continue

        def current_union_rank(family_id: str) -> tuple:
            family = filtered_families[family_id]
            marriage = parse_exact_gedcom_date(family.get("marriage_date", ""))
            year = marriage[0] if marriage else 0
            return (not family.get("divorced"), bool(family.get("married")), year, family_id)

        canonical_id = max(family_ids, key=current_union_rank)
        canonical = filtered_families[canonical_id]
        all_children = []
        for family_id in sorted(family_ids):
            all_children.extend(filtered_families[family_id]["children"])
            if family_id != canonical_id:
                del filtered_families[family_id]
        canonical["children"] = list(dict.fromkeys(all_children))

    filtered_people = {pid: person for pid, person in people.items() if pid in selected_people}
    return filtered_people, filtered_families


def print_branch_list(people: dict[str, dict], families: dict[str, dict], root_id: str) -> None:
    print(f'Branches for {people[root_id]["name"]} [{root_id}]')
    for token, description in available_branches(people, families, root_id):
        print(f"  --include-branch {token:<28} {description}")
    print("Attached spouses are listed as people, but their parents and siblings are not expanded.")


