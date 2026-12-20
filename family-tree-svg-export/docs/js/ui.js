/* Browser UI wiring: file input, render/check, download, and zoom controls. */
(() => {
  const FamilyTree = (typeof window !== 'undefined' ? (window.FamilyTree = window.FamilyTree || {}) : require('./svg_renderer.js'));
  const {parseGedcom, validateGedcom, buildValidatedSvg} = FamilyTree;

  function initUI(doc, win) {
    const $ = (id)=>doc.getElementById(id);
    const statusEl = $("status");
    const outputEl = $("output");
    const downloadBtn = $("downloadBtn");
    const zoomInBtn = $("zoomInBtn");
    const zoomOutBtn = $("zoomOutBtn");
    const zoomResetBtn = $("zoomResetBtn");
    const zoomLabel = $("zoomLabel");
    let lastSvg = "";
    let lastName = "family-tree.svg";
    let zoom = 1;

    function applyZoom() {
      const svg = outputEl.querySelector("svg");
      if (svg) {
        svg.style.transformOrigin = "0 0";
        svg.style.transform = `scale(${zoom})`;
      }
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
      const hasSvg = !!svg;
      zoomInBtn.disabled = !hasSvg;
      zoomOutBtn.disabled = !hasSvg;
      zoomResetBtn.disabled = !hasSvg;
    }
    function setZoom(next) {
      zoom = Math.min(4, Math.max(0.2, next));
      applyZoom();
      console.info("[family-tree] zoom", {zoom: Math.round(zoom * 100)});
    }

    function setStatus(msg, kind) { statusEl.className = kind || "meta"; statusEl.textContent = msg; }
    function download(name, text) {
      const blob = new win.Blob([text], {type:"image/svg+xml;charset=utf-8"});
      const url = win.URL.createObjectURL(blob);
      const a = doc.createElement("a"); a.href=url; a.download=name; doc.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>win.URL.revokeObjectURL(url), 1000);
    }

    $("renderBtn").addEventListener("click", async () => {
      const file = $("gedcom").files && $("gedcom").files[0];
      if (!file) { console.warn("[family-tree] render requested without a GEDCOM file"); setStatus("Choose a .ged file first.", "error"); return; }
      downloadBtn.disabled = true; lastSvg = "";
      console.info("[family-tree] reading GEDCOM", {name: file.name, size: file.size});
      setStatus("Reading and rendering...", "meta");
      try {
        const text = await file.text();
        const {people, families} = parseGedcom(text);
        if (!Object.keys(people).length) throw new Error("no individual records found in GEDCOM");
        const summary = validateGedcom(people, families);
        console.info("[family-tree] GEDCOM parsed", {people: summary.people, families: summary.families, relationships: summary.relationships, warnings: summary.warnings.length});
        const warnings = summary.warnings.slice();
        for (const w of warnings) console.warn("[family-tree] GEDCOM warning:", w);
        if ($("checkOnly").checked) {
          let msg = `GEDCOM references OK: ${summary.people} people, ${summary.families} families, ${summary.relationships} parent-child families.`;
          if (warnings.length) msg += "\n\nWarnings:\n- " + warnings.join("\n- ");
          console.info("[family-tree] check-only completed", {ok: true, warnings: warnings.length});
          setStatus(msg, warnings.length ? "meta" : "ok");
          outputEl.innerHTML = '<span class="meta">Check completed (no SVG rendered).</span>';
          zoom = 1; applyZoom();
          return;
        }
        const rootName = $("root").value.trim() || null;
        if (rootName) console.info("[family-tree] root name requested", {rootName});
        const {built, validation, active, omitted} = buildValidatedSvg(people, families, $("title").value.trim() || "Family Tree", rootName, $("omitConflicts").checked);
        if (rootName) {
          if (built.rootMatched && people[built.rootId]) console.info("[family-tree] root name matched", {name: people[built.rootId].name, id: built.rootId});
          else console.warn("[family-tree] root name did not match any individual; using most-connected person", {rootName});
        }
        for (const fid of omitted) warnings.push(`Omitted invalid family ${fid} for this render; its connectors and event labels are excluded.`);
        lastSvg = built.svg;
        lastName = (file.name.replace(/\.ged$/i, "") || "family-tree") + ".svg";
        outputEl.innerHTML = lastSvg;
        applyZoom();
        let msg = `Rendered and validated SVG: ${built.peopleCount} people, ${Object.keys(active).length} family records, ${(built.maxLevel-built.minLevel+1)} generations, ${validation.relationships} connectors, ${validation.sibling_groups} sibling groups.`;
        if (rootName) {
          if (built.rootMatched && people[built.rootId]) msg += `\nRoot name matched ${people[built.rootId].name} (${built.rootId}); card highlighted in gold.`;
          else msg += `\nRoot name "${rootName}" did not match any individual; generations are centered on the most-connected person instead.`;
        }
        if (omitted.length) msg += `\nOmitted ${omitted.length} conflicting family records; all ${built.peopleCount} individual cards remain in the SVG.`;
        if (warnings.length) msg += "\n\nWarnings:\n- " + warnings.join("\n- ");
        console.info("[family-tree] render completed", {people: built.peopleCount, families: Object.keys(active).length, generations: (built.maxLevel-built.minLevel+1), connectors: validation.relationships, siblingGroups: validation.sibling_groups, omitted: omitted.length, warnings: warnings.length});
        setStatus(msg, "ok");
        downloadBtn.disabled = false;
      } catch (e) {
        console.error("[family-tree] render/check failed:", e);
        outputEl.innerHTML = '<span class="meta">No SVG produced.</span>';
        zoom = 1; applyZoom();
        setStatus(String(e && e.message ? e.message : e), "error");
      }
    });
    downloadBtn.addEventListener("click", () => {
      if (!lastSvg) return;
      console.info("[family-tree] downloading SVG", {name: lastName, bytes: lastSvg.length});
      download(lastName, lastSvg);
    });

    zoomInBtn.addEventListener("click", () => setZoom(zoom * 1.2));
    zoomOutBtn.addEventListener("click", () => setZoom(zoom / 1.2));
    zoomResetBtn.addEventListener("click", () => setZoom(1));
    applyZoom();
  }

  FamilyTree.initUI = initUI;
  if (typeof module !== 'undefined' && module.exports) module.exports = FamilyTree;
})();
