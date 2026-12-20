/* Shared constants and helpers for the browser GEDCOM -> SVG renderer. */
(() => {
  const FamilyTree = (typeof window !== 'undefined' ? (window.FamilyTree = window.FamilyTree || {}) : {});

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SEX_COLORS = { M: ["male", "#e8f1fa"], F: ["female", "#f7edf2"] };
  const UNSPECIFIED_COLOR = "#fffdf7";
  const MONTHS = {JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,OCT:10,NOV:11,DEC:12};

  function clean(v) { return String(v || "").replace(/\//g, " ").trim().replace(/\s+/g, " "); }
  function fold(s) { return String(s || "").toLocaleLowerCase(); }
  // Match person names the way the CLI does (spaces ignored), and also tolerate
  // slashes and Hebrew vowel/diacritic marks in the browser UI.
  function normalizeName(v) {
    return clean(v).replace(/\s+/g, "").normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  }
  function esc(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function num(n) { return String(+parseFloat(Number(n).toFixed(10))); }
  function sum(a){ return a.reduce((x,y)=>x+y,0); }
  function avg(a){ return a.length ? sum(a)/a.length : 0; }
  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  function decodeAttr(v) { return String(v).replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>'); }

  function birthSortKey(person) {
    const value = String(person.birth || "").toUpperCase();
    const name = fold(person.name);
    let m = value.match(/\b(\d{1,2})\s+([A-Z]{3})\s+(\d{3,4})\b/);
    if (m && MONTHS[m[2]]) return [0, +m[3], MONTHS[m[2]], +m[1], name];
    m = value.match(/\b([A-Z]{3})\s+(\d{3,4})\b/);
    if (m && MONTHS[m[1]]) return [0, +m[2], MONTHS[m[1]], 1, name];
    m = value.match(/\b(\d{3,4})\b/);
    if (m) return [0, +m[1], 0, 0, name];
    return [1, 9999, 12, 31, name];
  }
  function cmpKey(a,b){ for(let i=0;i<Math.max(a.length,b.length);i++){ const av=a[i]??0,bv=b[i]??0; if(av<bv) return -1; if(av>bv) return 1; } return 0; }
  function sortBy(arr, fn){ return arr.slice().sort((a,b)=>cmpKey(fn(a), fn(b))); }

  function parseExactGedcomDate(value) {
    value = String(value || "").trim().toUpperCase();
    let m = value.match(/^(\d{1,2}) ([A-Z]{3}) (\d{3,4})$/);
    if (m && MONTHS[m[2]]) {
      const day=+m[1], month=MONTHS[m[2]], year=+m[3];
      const d = new Date(Date.UTC(year, month-1, day));
      if (d.getUTCFullYear()===year && d.getUTCMonth()===month-1 && d.getUTCDate()===day) return [year, month, day];
      return null;
    }
    m = value.match(/^([A-Z]{3}) (\d{3,4})$/);
    if (m && MONTHS[m[1]]) return [+m[2], MONTHS[m[1]], null];
    m = value.match(/^(\d{3,4})$/);
    if (m) return [+m[1], null, null];
    return null;
  }
  function definitelyBefore(first, second) {
    const [fy,fm,fd]=first, [sy,sm,sd]=second;
    if (fy !== sy) return fy < sy;
    if (fm == null || sm == null || fd == null || sd == null) return false;
    return fm < sm || (fm===sm && fd < sd);
  }
  function moreThanYearApart(earlier, later) {
    const [ey,em,ed]=earlier, [ly,lm,ld]=later;
    if (ey === ly) return false;
    if (em!=null && ed!=null && lm!=null && ld!=null) return (Date.UTC(ly,lm-1,ld)-Date.UTC(ey,em-1,ed))/86400000 > 366;
    return ly - ey >= 2;
  }

  Object.assign(FamilyTree, {
    SVG_NS, SEX_COLORS, UNSPECIFIED_COLOR, MONTHS,
    clean, fold, normalizeName, esc, num, sum, avg, clone, decodeAttr,
    birthSortKey, cmpKey, sortBy,
    parseExactGedcomDate, definitelyBefore, moreThanYearApart,
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = FamilyTree;
})();
