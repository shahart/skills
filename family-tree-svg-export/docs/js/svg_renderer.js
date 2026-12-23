/* SVG construction, validation, and the omit-conflicting-families retry loop. */
(() => {
  const FamilyTree = (typeof window !== 'undefined' ? (window.FamilyTree = window.FamilyTree || {}) : require('./layout.js'));
  const {SEX_COLORS, esc, num, avg, cmpKey, clone, birthSortKey, decodeAttr, computeLayout} = FamilyTree;

  function appendChrome(out, people, families, title, L) {
    const {positions, levels, boxW, boxH, gapY, marginX, marginY, titleH, width, height} = L;
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${(width/96).toFixed(2)}in" height="${(height/96).toFixed(2)}in" viewBox="0 0 ${width} ${height}">`);
    out.push('<rect width="100%" height="100%" fill="#fbfaf6"/>');
    out.push('<style>text{font-family:Arial,"Noto Sans Hebrew",sans-serif;fill:#15263d}.name{font-size:24px;font-weight:600}.dates{font-size:16px;fill:#53657a}.gen{font-size:16px;font-weight:700;letter-spacing:1px;fill:#a57c38}.title{font-size:34px;font-weight:700}.sub,.legend{font-size:16px;fill:#53657a}.person-card{stroke:#344c68;stroke-width:2.5}.sex-male{fill:#e8f1fa}.sex-female{fill:#f7edf2}.sex-unspecified{fill:#fffdf7}.connector-underlay{fill:none;stroke:#fbfaf6;stroke-width:7;stroke-linecap:round;stroke-linejoin:round}.connector{fill:none;stroke:#718197;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}.divorced-union{stroke-dasharray:7 5}.family-event-label{font-size:13px;fill:#53657a;paint-order:stroke;stroke:#fbfaf6;stroke-width:5px;stroke-linejoin:round}.hub{fill:#718197;stroke:#fbfaf6;stroke-width:2}.childless-marker{fill:#fbfaf6;stroke:#718197;stroke-width:2.5}.person-card.root-card{stroke:#a57c38;stroke-width:6}.root-badge{font-size:12px;font-weight:700;letter-spacing:1px;fill:#a57c38}</style>');
    out.push(`<text class="title" x="${width/2}" y="50" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(title)}</text>`);
    out.push(`<text class="sub" x="${width/2}" y="78" text-anchor="middle">${Object.keys(people).length} people · ${Object.keys(families).length} family records</text>`);
    const legend=[["M","Male"],["F","Female"],["","Unspecified"]];
    const legendX = width/2 - 225;
    for (let i=0;i<legend.length;i++){ const [sex,label]=legend[i]; const cardClass=(SEX_COLORS[sex]||["unspecified"])[0]; const x=legendX+i*150; out.push(`<rect x="${x}" y="111" width="20" height="20" rx="5" class="sex-${cardClass}" stroke="#344c68" stroke-width="1.5"/>`); out.push(`<text class="legend" x="${x+137}" y="127" text-anchor="end" direction="ltr">${label}</text>`); }
    const generationLabel = (g) => {
      if (g === 0) return "Home generation";
      const n = Math.abs(g);
      let name;
      if (g > 0) {
        if (n === 1) name = "Children";
        else if (n === 2) name = "Grandchildren";
        else name = "Great-".repeat(n - 2) + "grandchildren";
      } else {
        if (n === 1) name = "Parents";
        else if (n === 2) name = "Grandparents";
        else name = "Great-".repeat(n - 2) + "grandparents";
      }
      return `${name} · ${n}`;
    };
    for (let row=0; row<levels.length; row++){ const g=levels[row]; const y=marginY + titleH + row*(boxH+gapY); out.push(`<text class="gen" x="${marginX}" y="${y-17}">${esc(generationLabel(g))}</text>`); }
  }

  function appendConnector(out, pathData, role, personRef, connectorClass) {
    out.push(`<path class="connector-underlay" d="${pathData}"/>`);
    const personAttr = personRef ? ` data-person-ref="${esc(personRef)}"` : "";
    const classAttr = connectorClass ? ` ${connectorClass}` : "";
    out.push(`<path class="connector${classAttr}" data-role="${role}"${personAttr} d="${pathData}"/>`);
  }

  function appendChildlessMarriages(out, families, L) {
    const {positions, boxW, boxH} = L;
    for (const [familyId, family] of Object.entries(families)) {
      const spouseIds = family.spouses.filter(p=>positions[p]);
      if (spouseIds.length < 2 || family.children.length || family.excluded_children || family.excluded_spouse || !family.married) continue;
      const spouseRows = new Set(spouseIds.map(p=>positions[p][1]));
      if (spouseRows.size !== 1) continue; // cross-row markers not drawn
      const spouseY = positions[spouseIds[0]][1];
      const spouseCenters = spouseIds.map(p=>positions[p][0]+boxW/2);
      const unionCenter = avg(spouseCenters);
      const laneY = spouseY + boxH + 34;
      out.push(`<g data-family-ref="${esc(familyId)}" data-childless="true">`);
      for (let i=0;i<spouseIds.length;i++) appendConnector(out, `M ${spouseCenters[i]} ${spouseY+boxH} V ${laneY}`, "spouse-stem", spouseIds[i], "");
      appendConnector(out, `M ${Math.min(...spouseCenters)} ${laneY} H ${Math.max(...spouseCenters)}`, "spouse-bar", null, (family.divorced && !family.excluded_spouse) ? "divorced-union" : "");
      const marriageDetails = [family.marriage_date||"", family.marriage_place||""].filter(Boolean);
      const marriageLabel = "Married" + (marriageDetails.length ? " · " + marriageDetails.join(" · ") : "");
      out.push(`<text class="family-event-label" data-role="marriage-label" data-family-ref="${esc(familyId)}" x="${unionCenter + 9}" y="${laneY + 15}" text-anchor="start">${esc(marriageLabel)}</text>`);
      if (family.divorced && !family.excluded_spouse) {
        const label = "Divorced" + (family.divorce_date ? ` · ${family.divorce_date}` : "");
        out.push(`<text class="family-event-label" data-role="divorce-label" data-family-ref="${esc(familyId)}" x="${unionCenter + 9}" y="${laneY + 30}" text-anchor="start">${esc(label)}</text>`);
      }
      out.push(`<circle class="childless-marker" data-role="childless-marker" cx="${unionCenter}" cy="${laneY}" r="8"/>`);
      out.push(`<circle class="hub" cx="${unionCenter}" cy="${laneY}" r="5"/>`);
      out.push('</g>');
    }
  }

  function routeFamilies(families, L) {
    const {positions, boxW} = L;
    const routeable=[];
    for (const [familyId, fam] of Object.entries(families)) {
      const spouseIds = fam.spouses.filter(p=>positions[p]);
      const kidIds = fam.children.filter(p=>positions[p]);
      if (!spouseIds.length || !kidIds.length) continue;
      const parentY = positions[spouseIds[0]][1];
      const childY = Math.min(...kidIds.map(p=>positions[p][1]));
      if (childY <= parentY) continue;
      const spouseRows = new Set(spouseIds.map(p=>positions[p][1]));
      const childRows = new Set(kidIds.map(p=>positions[p][1]));
      if (spouseRows.size !== 1 || childRows.size !== 1) continue; // invalid layout; validator will reject
      const centers = spouseIds.map(p=>positions[p][0] + boxW/2);
      const parentCenter = avg(centers);
      const childCenters = kidIds.map(p=>positions[p][0] + boxW/2);
      const childCenter = (Math.min(...childCenters)+Math.max(...childCenters))/2;
      routeable.push({familyId, spouses:spouseIds, kids:kidIds, parentY, childY, parentCenters:centers, parentCenter, childCenters, childCenter});
    }
    const byGap = new Map();
    for (const r of routeable){ const k=`${r.parentY}|${r.childY}`; if(!byGap.has(k)) byGap.set(k,[]); byGap.get(k).push(r); }
    return byGap;
  }

  function wrapLabel(label, maxChars) {
    const words = label.split(/\s+/); let cur="";
    const wrapped=[];
    for (const w of words){ const t=cur?cur+" "+w:w; if(t.length>maxChars && cur){ wrapped.push(cur); cur=w; } else cur=t; }
    if(cur) wrapped.push(cur);
    return wrapped;
  }

  function appendRoutes(out, byGap, families, L) {
    const {boxH} = L;
    for (const routes of byGap.values()) {
      routes.sort((a,b)=> (a.parentCenter-b.parentCenter) || (a.childCenter-b.childCenter) || a.familyId.localeCompare(b.familyId));
      const parentY = routes[0].parentY, childY = routes[0].childY;
      const gapH = childY - (parentY + boxH);
      const usable = Math.max(0, gapH - 16);
      for (let laneIndex=0; laneIndex<routes.length; laneIndex++) {
        const route = routes[laneIndex];
        const fraction = (laneIndex + 1) / (routes.length + 1);
        const inset = 8 + usable * 0.35 * fraction;
        const parentLaneY = parentY + boxH + inset;
        const childLaneY = childY - inset;
        const family = families[route.familyId];
        out.push(`<g data-family-ref="${esc(route.familyId)}" data-parent-lane="${parentLaneY}" data-child-lane="${childLaneY}">`);
        for (let i=0;i<route.spouses.length;i++) appendConnector(out, `M ${route.parentCenters[i]} ${parentY+boxH} V ${parentLaneY}`, "parent-stem", route.spouses[i], "");
        appendConnector(out, `M ${Math.min(...route.parentCenters)} ${parentLaneY} H ${Math.max(...route.parentCenters)}`, "spouse-bar", null, (family.divorced && !family.excluded_spouse) ? "divorced-union":"");
        const labels=[];
        const mDate=family.marriage_date||"", mPlace=family.marriage_place||"";
        if ((mDate||mPlace) && !family.excluded_spouse) labels.push("Married · " + [mDate,mPlace].filter(Boolean).join(" · "));
        if (family.divorced && !family.excluded_spouse) labels.push("Divorced" + (family.divorce_date ? ` · ${family.divorce_date}` : ""));
        let line=0;
        for (const label of labels) {
          // simple wrap by words ~36 chars
          for (const w of wrapLabel(label, 36)){ const y = parentLaneY + 15 + line*15; const role = label.startsWith("Divorced") ? "divorce-label" : "marriage-label"; out.push(`<text class="family-event-label" data-role="${role}" data-family-ref="${esc(route.familyId)}" x="${route.parentCenter + 9}" y="${y}" text-anchor="start" direction="auto" unicode-bidi="plaintext">${esc(w)}</text>`); line++; }
        }
        appendConnector(out, `M ${route.parentCenter} ${parentLaneY} V ${childLaneY} H ${route.childCenter}`, "family-link", null, "");
        appendConnector(out, `M ${Math.min(...route.childCenters)} ${childLaneY} H ${Math.max(...route.childCenters)}`, "child-bar", null, "");
        for (let i=0;i<route.kids.length;i++) appendConnector(out, `M ${route.childCenters[i]} ${childLaneY} V ${childY}`, "child-stem", route.kids[i], "");
        out.push('</g>');
      }
    }
  }

  function appendPersonCards(out, people, L, rootId) {
    const {positions, layers, levels, boxW, boxH} = L;
    for (const level of levels) {
      for (const pid of (layers.get(level)||[])) {
        const p = people[pid]; const [x,y] = positions[pid];
        const cardClass = (SEX_COLORS[p.sex]||["unspecified"])[0];
        const isRoot = pid === rootId;
        const rootAttr = isRoot ? ' data-root="true"' : '';
        const rootClass = isRoot ? ' root-card' : '';
        out.push(`<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="14" data-person-ref="${esc(pid)}" data-sex="${esc(p.sex||"")}"${rootAttr} class="person-card sex-${cardClass}${rootClass}"/>`);
        const name = p.name || pid;
        out.push(`<text class="name" x="${x+boxW/2}" y="${y+38}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(name)}</text>`);
        const dates=[]; if (p.birth) dates.push(`נ׳ ${p.birth}`); if (p.death) dates.push(`נפ׳ ${p.death}`);
        if (dates.length) out.push(`<text class="dates" x="${x+boxW/2}" y="${y+76}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(dates.join(" · "))}</text>`);
        if (isRoot) out.push(`<text class="root-badge" x="${x+boxW-18}" y="${y+boxH-12}" text-anchor="end" direction="ltr">ROOT</text>`);
      }
    }
  }

  function buildSvg(people, families, title, rootName) {
    const L = computeLayout(people, families, rootName);
    const {layers, levels, boxW, boxH, width, height} = L;
    const out = [];
    appendChrome(out, people, families, title, L);
    appendChildlessMarriages(out, families, L);
    appendRoutes(out, routeFamilies(families, L), families, L);
    appendPersonCards(out, people, L, L.rootMatched ? L.rootId : null);
    out.push('</svg>');
    return {svg: out.join("\n"), peopleCount:Object.keys(people).length, familyCount:Object.keys(families).length, minLevel:Math.min(...levels), maxLevel:Math.max(...levels), positions: L.positions, boxW, boxH, width, height, rootId: L.rootId, rootMatched: L.rootMatched};
  }

  function validateSvg(svgText, people, families, built) {
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgText, "image/svg+xml");
      if (doc.getElementsByTagName("parsererror").length) throw new Error("generated SVG is not well-formed XML");
      const root = doc.documentElement;
      if (root.localName !== "svg") throw new Error("generated document root is not an SVG element");
    } else {
      if (!/^<svg[\s>]/.test(String(svgText).trim()) || !String(svgText).trim().endsWith('</svg>')) throw new Error("generated SVG is not well-formed XML");
    }
    const refRe = /<rect\b[^>]*\bdata-person-ref="([^"]+)"[^>]*>/g;
    const refs = [];
    let m; while ((m = refRe.exec(svgText))) refs.push(decodeAttr(m[1]));
    if (refs.length !== Object.keys(people).length || new Set(refs).size !== refs.length) throw new Error(`SVG person cards do not match GEDCOM individuals (${refs.length} cards for ${Object.keys(people).length} people)`);
    for (const ref of refs) if (!people[ref]) throw new Error(`SVG contains an unknown person reference ${ref}`);
    for (const pid of Object.keys(people)) if (!refs.includes(pid)) throw new Error(`SVG is missing person card for ${pid}`);

    // layout consistency checks (match Python validate_svg)
    for (const [familyId, family] of Object.entries(families)) {
      const spouses = family.spouses.filter(p=>built.positions[p]);
      const kids = family.children.filter(p=>built.positions[p]);
      if (spouses.length && kids.length) {
        const spouseRows = new Set(spouses.map(p=>built.positions[p][1]));
        const childRows = new Set(kids.map(p=>built.positions[p][1]));
        if (spouseRows.size !== 1 || childRows.size !== 1) {
          const describe = (ids)=>ids.map(ref=>`${people[ref].name} (${ref}) at y=${num(built.positions[ref][1])}`).join(', ');
          throw new Error(`family ${familyId} cannot be laid out: parents or siblings are split across generation rows. Parents: ${describe(spouses)}. Children: ${describe(kids)}. This means the same person graph implies conflicting generations, often because of a mistaken family link or a pedigree loop. Check these people and their FAMS/FAMC records in the GEDCOM.`);
        }
      }
    }

    const connectorRefs = [];
    const childlessRefs = [];
    const gRe = /<g\b([^>]*?)data-family-ref="([^"]+)"([^>]*)>/g;
    let gm;
    while ((gm = gRe.exec(svgText))) {
      const attrs = gm[1] + " " + gm[3];
      const fid = decodeAttr(gm[2]);
      if (/data-childless="true"/.test(attrs)) childlessRefs.push(fid); else connectorRefs.push(fid);
    }
    const expectedChildless = new Set(Object.entries(families).filter(([fid,f]) => f.spouses.length>=2 && f.children.length===0 && f.married && !f.excluded_children && !f.excluded_spouse).map(([fid])=>fid));
    if (childlessRefs.length !== new Set(childlessRefs).size || new Set(childlessRefs).size !== expectedChildless.size || [...expectedChildless].some(x=>!childlessRefs.includes(x))) throw new Error("SVG childless-marriage markers do not match documented childless marriages");

    const expected = new Set();
    for (const [familyId, family] of Object.entries(families)) {
      const spouses = family.spouses.filter(p=>built.positions[p]);
      const kids = family.children.filter(p=>built.positions[p]);
      if (spouses.length && kids.length && Math.min(...kids.map(k=>built.positions[k][1])) > built.positions[spouses[0]][1]) expected.add(familyId);
    }
    if (connectorRefs.length !== new Set(connectorRefs).size || expected.size !== connectorRefs.length || [...expected].some(x=>!connectorRefs.includes(x))) throw new Error("SVG family connectors do not match the rendered parent-child relationships");

    let checked=0;
    for (const [familyId, family] of Object.entries(families)) {
      const kids = family.children.filter(p=>built.positions[p]);
      if (kids.length < 2) continue;
      const actual = kids.slice().sort((a,b)=>built.positions[a][0]-built.positions[b][0]);
      const expectedOrder = kids.slice().sort((a,b)=>cmpKey(birthSortKey(people[a]), birthSortKey(people[b])));
      if (actual.join("|") !== expectedOrder.join("|")) throw new Error(`siblings in family ${familyId} are not ordered oldest to youngest from left to right`);
      checked++;
    }
    return {people: refs.length, relationships: connectorRefs.length, sibling_groups: checked};
  }

  function buildValidatedSvg(people, families, title, rootName, omitConflictingFamilies) {
    let active = clone(families);
    const omitted = [];
    while (true) {
      const built = buildSvg(people, active, title, rootName);
      try {
        const validation = validateSvg(built.svg, people, active, built);
        return {built, validation, active, omitted};
      } catch (e) {
        const msg = String(e && e.message || e);
        let m = msg.match(/^family (\S+) cannot be laid out:/);
        if (!m) m = msg.match(/^siblings in family (\S+) are not ordered/);
        if (!m) m = msg.match(/^family (\S+) connector does not attach/);
        if (!omitConflictingFamilies || !m || !active[m[1]]) throw e;
        const fid = m[1];
        delete active[fid];
        omitted.push(fid);
        console.warn("[family-tree] omitted conflicting family for render:", fid, msg);
      }
    }
  }

  Object.assign(FamilyTree, {buildSvg, validateSvg, buildValidatedSvg});
  if (typeof module !== 'undefined' && module.exports) module.exports = FamilyTree;
})();
