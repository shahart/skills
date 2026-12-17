from pathlib import Path

DEFAULT_OUT = Path.cwd() / "family-tree-export"
SVG_NS = "http://www.w3.org/2000/svg"
SVG_NAMESPACES = {"svg": SVG_NS}
SEX_COLORS = {"M": ("male", "#e8f1fa"), "F": ("female", "#f7edf2")}
UNSPECIFIED_COLOR = "#fffdf7"
