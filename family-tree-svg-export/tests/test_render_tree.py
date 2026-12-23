import sys
import unittest
import xml.etree.ElementTree as ET
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import render_tree


class FamilyTreeSvgTests(unittest.TestCase):
    def setUp(self):
        self.people = {
            "@I1@": {"id": "@I1@", "name": "Parent One", "sex": "M", "birth": "1960", "death": "", "parents": [], "families": []},
            "@I2@": {"id": "@I2@", "name": "Parent Two", "sex": "F", "birth": "1962", "death": "", "parents": [], "families": []},
            "@I3@": {"id": "@I3@", "name": "Young Child", "sex": "M", "birth": "2012", "death": "", "parents": ["@F1@"], "families": []},
            "@I4@": {"id": "@I4@", "name": "Oldest Child", "sex": "F", "birth": "1 JAN 2008", "death": "", "parents": ["@F1@"], "families": []},
            "@I5@": {"id": "@I5@", "name": "Unknown Date Child", "sex": "", "birth": "", "death": "", "parents": ["@F1@"], "families": []},
            "@I6@": {"id": "@I6@", "name": "Other Parent One", "sex": "M", "birth": "1961", "death": "", "parents": [], "families": []},
            "@I7@": {"id": "@I7@", "name": "Other Parent Two", "sex": "F", "birth": "1963", "death": "", "parents": [], "families": []},
            "@I8@": {"id": "@I8@", "name": "Other Child", "sex": "M", "birth": "2010", "death": "", "parents": ["@F2@"], "families": []},
            "@I9@": {"id": "@I9@", "name": "Child's Spouse", "sex": "F", "birth": "2009", "death": "", "parents": [], "families": []},
        }
        self.families = {
            "@F1@": {"spouses": ["@I1@", "@I2@"], "children": ["@I3@", "@I4@", "@I5@"]},
            "@F2@": {"spouses": ["@I6@", "@I7@"], "children": ["@I8@"]},
            "@F3@": {"spouses": ["@I1@", "@I6@"], "children": [], "married": True, "marriage_date": "1 JAN 1990", "divorced": True, "divorce_date": "1 JAN 2000"},
            "@F4@": {"spouses": ["@I4@", "@I9@"], "children": []},
        }
        self.svg = render_tree.build_svg(self.people, self.families, "Test Tree", "Parent One")[0]

    def test_birth_dates_sort_oldest_first_and_unknown_last(self):
        keys = {pid: render_tree.birth_sort_key(person) for pid, person in self.people.items()}
        self.assertLess(keys["@I4@"], keys["@I3@"])
        self.assertLess(keys["@I3@"], keys["@I5@"])

    def test_generated_svg_has_complete_people_connectors_and_sibling_order(self):
        summary = render_tree.validate_svg(self.people, self.families, self.svg)
        self.assertEqual(summary, {"people": 9, "relationships": 2, "sibling_groups": 1})
        root = ET.fromstring(self.svg)
        ns = {"svg": render_tree.SVG_NS}
        x_by_id = {
            node.get("data-person-ref"): float(node.get("x"))
            for node in root.findall(".//svg:rect[@data-person-ref]", ns)
        }
        actual = sorted(self.families["@F1@"]["children"], key=x_by_id.__getitem__)
        self.assertEqual(actual, ["@I4@", "@I3@", "@I5@"])  # oldest to youngest, unknown last
        card_width = float(root.find(".//svg:rect[@data-person-ref='@I1@']", ns).get("width"))
        parent_center = sum(x_by_id[pid] + card_width / 2 for pid in self.families["@F1@"]["spouses"]) / 2
        child_centers = [x_by_id[pid] + card_width / 2 for pid in self.families["@F1@"]["children"]]
        child_group_center = (min(child_centers) + max(child_centers)) / 2
        self.assertLessEqual(abs(parent_center - child_group_center), 300)

        groups = [
            group for group in root.findall(".//svg:g[@data-family-ref]", ns)
            if group.get("data-childless") != "true"
        ]
        lanes = {(group.get("data-parent-lane"), group.get("data-child-lane")) for group in groups}
        self.assertEqual(len(lanes), 2)  # distinct families in one generation gap get distinct lanes

    def test_person_cards_use_soft_sex_colors(self):
        root = ET.fromstring(self.svg)
        ns = {"svg": render_tree.SVG_NS}
        cards = {node.get("data-person-ref"): node for node in root.findall(".//svg:rect[@data-person-ref]", ns)}
        self.assertIn("sex-male", cards["@I1@"].get("class", ""))
        self.assertIn("sex-female", cards["@I2@"].get("class", ""))
        self.assertIn("sex-unspecified", cards["@I5@"].get("class", ""))

    def test_excluding_one_parent_keeps_children_and_other_parent(self):
        people, families = render_tree.exclude_people(self.people, self.families, ["Parent One"])
        self.assertNotIn("@I1@", people)
        self.assertEqual(families["@F1@"]["spouses"], ["@I2@"])
        self.assertEqual(families["@F1@"]["children"], ["@I3@", "@I4@", "@I5@"])
        svg, *_ = render_tree.build_svg(people, families, "Filtered", None)
        summary = render_tree.validate_svg(people, families, svg)
        self.assertEqual(summary["people"], 8)

    def test_excluding_child_does_not_mark_union_as_childless(self):
        people, families = render_tree.exclude_people(self.people, self.families, ["Young Child"])
        self.assertTrue(families["@F1@"].get("excluded_children"))
        svg, *_ = render_tree.build_svg(people, families, "Filtered", None)
        root = ET.fromstring(svg)
        ns = {"svg": render_tree.SVG_NS}
        self.assertIsNone(root.find(".//svg:g[@data-family-ref='@F1@'][@data-childless='true']", ns))
        render_tree.validate_svg(people, families, svg)

    def test_excluding_spouse_hides_marriage_and_divorce_details(self):
        families = {family_id: dict(family) for family_id, family in self.families.items()}
        families["@F1@"].update({"married": True, "marriage_date": "1 JAN 2007", "divorced": True, "divorce_date": "1 JAN 2021"})
        people, families = render_tree.exclude_people(self.people, families, ["Parent One"])
        svg, *_ = render_tree.build_svg(people, families, "Filtered", None)
        root = ET.fromstring(svg)
        ns = {"svg": render_tree.SVG_NS}
        labels = ["".join(node.itertext()) for node in root.findall(".//svg:text[@data-family-ref='@F1@']", ns)]
        self.assertFalse(any("Married" in label or "Divorced" in label for label in labels))
        group = root.find(".//svg:g[@data-family-ref='@F1@']", ns)
        self.assertIsNotNone(group)
        for path in group.findall("svg:path[@data-role='spouse-bar']", ns):
            self.assertNotIn("divorced-union", path.get("class", ""))
        render_tree.validate_svg(people, families, svg)

    def test_excluding_ambiguous_name_fragment_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            render_tree.exclude_people(self.people, self.families, ["Child"])

    def test_married_couple_without_children_is_marked(self):
        root = ET.fromstring(self.svg)
        ns = {"svg": render_tree.SVG_NS}
        group = root.find(".//svg:g[@data-family-ref='@F3@'][@data-childless='true']", ns)
        self.assertIsNotNone(group)
        labels = {
            node.get("data-role"): "".join(node.itertext())
            for node in root.findall(".//svg:text[@data-family-ref='@F3@']", ns)
        }
        self.assertIn("Married · 1 JAN 1990", labels["marriage-label"])
        self.assertNotIn("childless-label", labels)
        self.assertIsNotNone(group.find(".//svg:circle[@data-role='childless-marker']", ns))
        self.assertIn("Divorced · 1 JAN 2000", labels["divorce-label"])

    def test_gedcom_parser_records_marr_event(self):
        gedcom = "0 @I1@ INDI\n1 NAME One /Person/\n0 @I2@ INDI\n1 NAME Two /Person/\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR Y\n2 DATE 1 JAN 2000\n0 TRLR\n"
        with TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "married.ged"
            path.write_text(gedcom, encoding="utf-8")
            _, families = render_tree.parse_gedcom(path)
        self.assertTrue(families["@F1@"].get("married"))
        self.assertEqual(families["@F1@"]["marriage_date"], "1 JAN 2000")

    def test_couple_is_adjacent_while_siblings_keep_birth_order(self):
        svg, *_ = render_tree.build_svg(self.people, self.families, "Test Tree", "Parent One")
        root = ET.fromstring(svg)
        ns = {"svg": render_tree.SVG_NS}
        x_by_id = {
            node.get("data-person-ref"): float(node.get("x"))
            for node in root.findall(".//svg:rect[@data-person-ref]", ns)
        }
        y_by_id = {
            node.get("data-person-ref"): float(node.get("y"))
            for node in root.findall(".//svg:rect[@data-person-ref]", ns)
        }
        self.assertEqual(abs(x_by_id["@I4@"] - x_by_id["@I9@"]), 340)
        for family_id, family in self.families.items():
            spouses = family["spouses"]
            if len(spouses) == 2 and y_by_id[spouses[0]] == y_by_id[spouses[1]]:
                self.assertEqual(abs(x_by_id[spouses[0]] - x_by_id[spouses[1]]), 340, family_id)
        sibling_order = sorted(self.families["@F1@"]["children"], key=x_by_id.__getitem__)
        self.assertEqual(sibling_order, ["@I4@", "@I3@", "@I5@"])

    def test_wide_generation_renders_without_exhaustive_alignment_search(self):
        people = {
            f"@I{index}@": {"id": f"@I{index}@", "name": f"Person {index}", "sex": "", "birth": "", "death": "", "parents": [], "families": []}
            for index in range(30)
        }
        svg, count, *_ = render_tree.build_svg(people, {}, "Wide Tree", None)
        self.assertEqual(count, 30)
        self.assertEqual(render_tree.validate_svg(people, {}, svg)["people"], 30)

    def test_optional_conflicting_family_omission_retries_validation(self):
        families = {"@F1@": {}, "@F2@": {}}

        def fake_build(people, active_families, title, root_name, omit_cross_row_marriages=False):
            return "<svg/>", len(people), len(active_families), 0, 0

        def fake_validate(people, active_families, svg, omit_cross_row_marriages=False):
            if "@F1@" in active_families:
                raise ValueError("family @F1@ cannot be laid out: parents and children split")
            return {"people": len(people), "relationships": 0, "sibling_groups": 0}

        with patch.object(render_tree, "build_svg", side_effect=fake_build), patch.object(
            render_tree, "validate_svg", side_effect=fake_validate
        ):
            result, validation, active, omitted = render_tree.build_validated_svg(
                {"@I1@": {"name": "One"}}, families, "Test", None, True
            )
        self.assertEqual(set(active), {"@F2@"})
        self.assertEqual(omitted, ["@F1@"])
        self.assertEqual(result[1], 1)
        self.assertEqual(validation["people"], 1)

    def test_validation_rejects_missing_person_card(self):
        damaged = self.svg.replace('<rect data-person-ref="@I4@"', '<rect data-person-ref="@I404@"', 1)
        with self.assertRaisesRegex(ValueError, "person cards"):
            render_tree.validate_svg(self.people, self.families, damaged)

    def test_validation_rejects_broken_family_reference(self):
        broken = {"@F1@": {"spouses": ["@I1@", "@I2@"], "children": ["@I404@"]}}
        with self.assertRaisesRegex(ValueError, "references missing people"):
            render_tree.validate_svg(self.people, broken, self.svg)

    def test_validation_rejects_person_card_outside_canvas(self):
        root = ET.fromstring(self.svg)
        ns = {"svg": render_tree.SVG_NS}
        card = next(node for node in root.findall(".//svg:rect[@data-person-ref]", ns) if node.get("data-person-ref") == "@I4@")
        card.set("x", "-1")
        damaged = ET.tostring(root, encoding="unicode")
        with self.assertRaisesRegex(ValueError, "outside the SVG canvas"):
            render_tree.validate_svg(self.people, self.families, damaged)

    def test_validation_rejects_malformed_xml(self):
        with self.assertRaisesRegex(ValueError, "not well-formed XML"):
            render_tree.validate_svg(self.people, self.families, "<svg>")

    def test_gedcom_validation_checks_reciprocal_family_links(self):
        people = {key: dict(value) for key, value in self.people.items()}
        people["@I1@"]["families"] = ["@F404@"]
        with self.assertRaisesRegex(ValueError, "FAMS points to missing family @F404@"):
            render_tree.validate_gedcom(people, self.families)

    def test_gedcom_validation_accepts_consistent_family_links(self):
        people = {key: dict(value) for key, value in self.people.items()}
        people["@I1@"]["families"] = ["@F1@"]
        people["@I2@"]["families"] = ["@F1@"]
        people["@I3@"]["parents"] = ["@F1@"]
        people["@I4@"]["parents"] = ["@F1@"]
        people["@I5@"]["parents"] = ["@F1@"]
        people["@I6@"]["families"] = ["@F2@"]
        people["@I7@"]["families"] = ["@F2@"]
        people["@I8@"]["parents"] = ["@F2@"]
        people["@I4@"]["families"] = ["@F4@"]
        people["@I9@"]["families"] = ["@F4@"]
        summary = render_tree.validate_gedcom(people, self.families)
        self.assertEqual(summary, {"people": 9, "families": 4, "relationships": 2, "warnings": []})

    def test_chronology_validation_warns_on_death_before_birth_and_late_child_birth(self):
        people = {key: dict(value) for key, value in self.people.items()}
        people["@I3@"].update(birth="1 JAN 2012", death="1 JAN 2010")
        people["@I1@"].update(birth="1960", death="1 JAN 2000")
        warnings = render_tree.validate_gedcom(people, self.families)["warnings"]
        self.assertTrue(any("death date before their birth date" in warning and "@I3@" in warning for warning in warnings))
        self.assertTrue(any("born more than a year after" in warning and "@I1@" in warning for warning in warnings))

    def test_chronology_validation_allows_posthumous_birth_within_a_year(self):
        people = {key: dict(value) for key, value in self.people.items()}
        people["@I1@"].update(birth="1960", death="1 JAN 2012")
        people["@I3@"].update(birth="1 OCT 2012")
        warnings = render_tree.validate_gedcom(people, self.families)["warnings"]
        self.assertFalse(any("born more than a year after" in warning and "@I1@" in warning for warning in warnings))

    def test_branch_selection_keeps_attached_in_law_but_not_their_kin(self):
        people = {}
        for person_id, name in (
            ("@R@", "Root"), ("@F@", "Father"), ("@M@", "Mother"), ("@S@", "Sibling"),
            ("@GF@", "Grandfather"), ("@GM@", "Grandmother"), ("@W@", "Wife"),
            ("@WF@", "Wife Father"), ("@WM@", "Wife Mother"), ("@C@", "Child"),
            ("@X@", "Child Spouse"), ("@XP@", "In-law Father"), ("@XM@", "In-law Mother"),
            ("@XS@", "In-law Sibling"), ("@SS@", "Sibling Spouse"), ("@N@", "Niece"),
        ):
            people[person_id] = {
                "id": person_id, "name": name, "sex": "", "birth": "", "death": "",
                "parents": [], "families": [],
            }
        families = {
            "@F1@": {"spouses": ["@F@", "@M@"], "children": ["@R@", "@S@"]},
            "@F2@": {"spouses": ["@GF@", "@GM@"], "children": ["@F@"]},
            "@F3@": {"spouses": ["@WF@", "@WM@"], "children": ["@W@"]},
            "@F4@": {"spouses": ["@R@", "@W@"], "children": ["@C@"]},
            "@F5@": {"spouses": ["@S@", "@SS@"], "children": ["@N@"]},
            "@F6@": {"spouses": ["@C@", "@X@"], "children": []},
            "@F7@": {"spouses": ["@XP@", "@XM@"], "children": ["@X@", "@XS@"]},
        }
        selected_people, selected_families = render_tree.include_family_branches(people, families, "@R@", ["all"])
        self.assertEqual(set(selected_people), {"@R@", "@F@", "@M@", "@S@", "@GF@", "@GM@", "@W@", "@WF@", "@WM@", "@C@", "@X@", "@SS@", "@N@"})
        self.assertNotIn("@XP@", selected_people)
        self.assertNotIn("@XM@", selected_people)
        self.assertNotIn("@XS@", selected_people)
        self.assertNotIn("@F7@", selected_families)

    def test_branch_selection_merges_duplicate_unions_and_uses_current_marriage(self):
        families = {key: dict(value) for key, value in self.families.items()}
        families["@F4@"].update(married=True, marriage_date="2023", divorced=False)
        families["@F5@"] = {
            "spouses": ["@I4@", "@I9@"], "children": ["@I8@"],
            "married": True, "marriage_date": "2007", "divorced": True, "divorce_date": "2021",
        }
        selected_people, selected_families = render_tree.include_family_branches(
            self.people, families, "@I1@", ["descendant:@I4@"]
        )
        unions = [family for family in selected_families.values() if set(family["spouses"]) == {"@I4@", "@I9@"}]
        self.assertEqual(len(unions), 1)
        self.assertEqual(unions[0]["marriage_date"], "2023")
        self.assertFalse(unions[0]["divorced"])
        self.assertEqual(unions[0]["children"], ["@I8@"])


if __name__ == "__main__":
    unittest.main()
