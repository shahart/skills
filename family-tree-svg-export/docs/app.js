/* Browser port of the Python GEDCOM -> SVG renderer. Dependency-free, runs locally. */
(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SEX_COLORS = { M: ["male", "#e8f1fa"], F: ["female", "#f7edf2"] };
  const UNSPECIFIED_COLOR = "#fffdf7";
  const MONTHS = {JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,OCT:10,NOV:11,DEC:12};

  function clean(v) { return String(v || "").replace(/\//g, " ").trim().replace(/\s+/g, " "); }
  function fold(s) { return String(s || "").toLocaleLowerCase(); }
  function esc(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function num(n) { return String(+parseFloat(Number(n).toFixed(10))); }
  function sum(a){ return a.reduce((x,y)=>x+y,0); }
  function avg(a){ return a.length ? sum(a)/a.length : 0; }
  function clone(x){ return JSON.parse(JSON.stringify(x)); }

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

  function parseGedcom(text) {
    const people = {}, families = {};
    let record = null, activeEvent = null;
    const lines = String(text).replace(/\r\n?/g,"\n").split("\n");
    for (const raw of lines) {
      let m = raw.match(/^0\s+(@[^ ]+@)\s+(INDI|FAM)\s*$/);
      if (m) {
        record = [m[2], m[1]]; activeEvent = null;
        if (record[0] === "INDI") people[record[1]] = {id:record[1], name:"", givn:"", surn:"", sex:"", birth:"", death:"", families:[], parents:[]};
        else families[record[1]] = {spouses:[], children:[], divorced:false, divorce_date:"", married:false, marriage_date:"", marriage_place:""};
        continue;
      }
      if (!record) continue;
      const lm = raw.match(/^(\d+)\s+(.*)$/); if (!lm) continue;
      const level = +lm[1], rest = lm[2];
      const tm = rest.match(/^([A-Z0-9_]+)(?:\s+(.*))?$/); if (!tm) continue;
      const tag = tm[1], value = (tm[2] || "").trim();
      const [kind, rid] = record;
      if (kind === "INDI") {
        const p = people[rid];
        if (level === 1) {
          activeEvent = (tag==="BIRT"||tag==="DEAT") ? tag : null;
          if (tag==="NAME" && !p.name) p.name = clean(value);
          else if (tag==="SEX") p.sex = value.toUpperCase();
          else if (tag==="FAMS") p.families.push(value);
          else if (tag==="FAMC") p.parents.push(value);
        } else if (level===2 && tag==="GIVN") p.givn = clean(value);
        else if (level===2 && tag==="SURN") p.surn = clean(value);
        else if (level===2 && tag==="DATE" && activeEvent==="BIRT" && !p.birth) p.birth = value;
        else if (level===2 && tag==="DATE" && activeEvent==="DEAT" && !p.death) p.death = value;
      } else {
        const f = families[rid];
        if (level === 1) {
          activeEvent = (tag==="DIV"||tag==="MARR") ? tag : null;
          if (tag==="HUSB"||tag==="WIFE") f.spouses.push(value);
          else if (tag==="CHIL") f.children.push(value);
          else if (tag==="DIV") f.divorced = true;
          else if (tag==="MARR") f.married = true;
        } else if (level===2 && tag==="DATE" && activeEvent==="DIV" && !f.divorce_date) f.divorce_date = value;
        else if (level===2 && tag==="DATE" && activeEvent==="MARR" && !f.marriage_date) f.marriage_date = value;
        else if (level===2 && tag==="PLAC" && activeEvent==="MARR" && !f.marriage_place) f.marriage_place = value;
      }
    }
    for (const p of Object.values(people)) if (!p.name) p.name = clean(`${p.givn} ${p.surn}`) || p.id;
    return {people, families};
  }

  function validateGedcom(people, families) {
    let relationships = 0;
    for (const [familyId, family] of Object.entries(families)) {
      for (const spouseId of family.spouses) {
        if (!people[spouseId]) throw new Error(`family ${familyId} references missing spouse ${spouseId}`);
        if (!(people[spouseId].families || []).includes(familyId)) throw new Error(`${spouseId} is a spouse in ${familyId} but is missing that FAMS link`);
      }
      for (const childId of family.children) {
        relationships += 1;
        if (!people[childId]) throw new Error(`family ${familyId} references missing child ${childId}`);
        const person = people[childId];
        if (!(person.parents || []).includes(familyId)) throw new Error(`${childId} is a child in ${familyId} but is missing that FAMC link`);
      }
    }
    for (const [personId, person] of Object.entries(people)) {
      for (const familyId of (person.families || [])) {
        const family = families[familyId];
        if (!family) throw new Error(`${personId} FAMS points to missing family ${familyId}`);
        if (!family.spouses.includes(personId)) throw new Error(`${personId} FAMS points to ${familyId} but that family does not list them as a spouse`);
      }
      for (const familyId of (person.parents || [])) {
        const family = families[familyId];
        if (!family) throw new Error(`${personId} FAMC points to missing family ${familyId}`);
        if (!family.children.includes(personId)) throw new Error(`${personId} FAMC points to ${familyId} but that family does not list them as a child`);
      }
    }
    const warnings = [];
    for (const [familyId, family] of Object.entries(families)) {
      for (const spouseId of family.spouses) {
        const person = people[spouseId];
        if (person && !(person.families || []).includes(familyId)) warnings.push(`${spouseId} is listed as a spouse in ${familyId} but the person's FAMS does not include it`);
      }
      for (const childId of family.children) {
        const person = people[childId];
        if (person && !(person.parents || []).includes(familyId)) warnings.push(`${childId} FAMC ${familyId} is not listed as a child in that family`);
      }
    }
    for (const person of Object.values(people)) {
      const birth = person.birth ? parseExactGedcomDate(person.birth) : null;
      const death = person.death ? parseExactGedcomDate(person.death) : null;
      if (birth && death && definitelyBefore(death, birth)) warnings.push(`${person.name} (${person.id}) has a death date before their birth date (${person.death} before ${person.birth})`);
      if (!birth) continue;
      for (const familyId of (person.parents || [])) {
        const family = families[familyId]; if (!family) continue;
        for (const parentId of family.spouses) {
          const parent = people[parentId]; if (!parent || !parent.death) continue;
          const d = parseExactGedcomDate(parent.death); if (!d) continue;
          if (definitelyBefore(d, birth) && moreThanYearApart(d, birth)) warnings.push(`${person.name} (${person.id}) was born more than a year after parent ${parent.name} (${parentId})'s recorded death in family ${familyId} (${parent.death} before ${person.birth})`);
        }
      }
    }
    return {people:Object.keys(people).length, families:Object.keys(families).length, relationships, warnings};
  }

  function resolveRootPerson(people, rootName) {
    if (!rootName) return null;
    const needle = fold(String(rootName).trim());
    for (const [pid, person] of Object.entries(people)) if (fold(person.name) === needle) return pid;
    return null;
  }

  function* permutations(arr) {
    if (arr.length <= 1) { yield arr.slice(); return; }
    for (let i=0;i<arr.length;i++) {
      const rest = arr.slice(0,i).concat(arr.slice(i+1));
      for (const p of permutations(rest)) yield [arr[i]].concat(p);
    }
  }

  function computeLayout(people, families, rootName) {
    const anchor = resolveRootPerson(people, rootName);
    const adjacency = new Map(), parents = new Map(), children = new Map();
    for (const pid of Object.keys(people)) { adjacency.set(pid,new Set()); parents.set(pid,new Set()); children.set(pid,new Set()); }
    for (const fam of Object.values(families)) {
      const spouses = fam.spouses.filter(p=>people[p]);
      const kids = fam.children.filter(p=>people[p]);
      for (let i=0;i<spouses.length;i++) for (let j=i+1;j<spouses.length;j++) { adjacency.get(spouses[i]).add(spouses[j]); adjacency.get(spouses[j]).add(spouses[i]); }
      for (const parent of spouses) for (const child of kids) {
        adjacency.get(parent).add(child); adjacency.get(child).add(parent);
        parents.get(child).add(parent); children.get(parent).add(child);
      }
    }
    const siblingGroups = new Map();
    function skey(pid){ const p=Array.from(parents.get(pid)).sort(); return p.length ? p.join("\0") : `self:${pid}`; }
    for (const pid of Object.keys(people)) { const k=skey(pid); if(!siblingGroups.has(k)) siblingGroups.set(k,[]); siblingGroups.get(k).push(pid); }
    let root = anchor;
    if (!root) root = Object.keys(people).sort((a,b)=>(adjacency.get(b).size-adjacency.get(a).size) || a.localeCompare(b))[0] || null;
    const generation = {};
    if (root) generation[root]=0;
    for (let iter=0; iter<Object.keys(people).length*3; iter++) {
      let changed=false;
      for (const fam of Object.values(families)) {
        const spouses=fam.spouses.filter(p=>people[p]); const kids=fam.children.filter(p=>people[p]);
        const known=spouses.filter(p=>generation[p]!==undefined).map(p=>generation[p]);
        if (known.length) {
          const g=Math.round(sum(known)/known.length);
          for (const p of spouses) if (generation[p]===undefined){generation[p]=g; changed=true;}
          for (const c of kids) if (generation[c]===undefined){generation[c]=g+1; changed=true;}
        } else if (kids.length) {
          const kk=kids.filter(p=>generation[p]!==undefined).map(p=>generation[p]);
          if (kk.length) { const g=Math.round(sum(kk)/kk.length)-1; for (const p of spouses) if (generation[p]===undefined){generation[p]=g; changed=true;} }
        }
      }
      if (!changed) break;
    }
    for (const pid of Object.keys(people)) if (generation[pid]===undefined) generation[pid]=0;

    const boxW=286, boxH=104, gapX=54, gapY=124, coupleGapExtra=180;
    const layers = new Map();
    for (const [pid,g] of Object.entries(generation)) { if(!layers.has(g)) layers.set(g,[]); layers.get(g).push(pid); }
    const levels = Array.from(layers.keys()).sort((a,b)=>a-b);
    for (const g of levels) layers.get(g).sort((a,b)=> fold(people[a].name).localeCompare(fold(people[b].name)) || a.localeCompare(b));
    function orderIndex(){ const o={}; for(const lev of levels) (layers.get(lev)||[]).forEach((pid,i)=>o[pid]=i); return o; }

    // barycentric sweeps
    for (let sweep=0; sweep<5; sweep++) {
      for (let li=1; li<levels.length; li++) {
        const g=levels[li], order=orderIndex();
        layers.get(g).sort((a,b)=>{
          function pk(pid){ const vals=Array.from(parents.get(pid)).filter(p=>order[p]!==undefined).map(p=>order[p]); const pg=Array.from(parents.get(pid)).sort().join("|")||pid; return [vals.length?avg(vals):(order[pid]??0), pg, birthSortKey(people[pid])]; }
          const pa=pk(a), pb=pk(b); if(pa[0]!==pb[0]) return pa[0]-pb[0]; if(pa[1]!==pb[1]) return pa[1]<pb[1]?-1:1; return cmpKey(pa[2],pb[2]);
        });
      }
      for (let li=levels.length-2; li>=0; li--) {
        const g=levels[li], order=orderIndex();
        layers.get(g).sort((a,b)=>{
          function ck(pid){ const pg=Array.from(parents.get(pid)).sort().join("|")||pid; const sibs=siblingGroups.get(skey(pid))||[pid]; let vals=[]; for(const s of sibs) for(const c of children.get(s)) if(order[c]!==undefined) vals.push(order[c]); if(!vals.length) for(const s of sibs) if(order[s]!==undefined) vals.push(order[s]); return [vals.length?avg(vals):(order[pid]??0), pg, birthSortKey(people[pid])]; }
          const ca=ck(a), cb=ck(b); if(ca[0]!==cb[0]) return ca[0]-cb[0]; if(ca[1]!==cb[1]) return ca[1]<cb[1]?-1:1; return cmpKey(ca[2],cb[2]);
        });
      }
    }

    const generationLayout = new Map();
    for (const g of levels) {
      const baseOrder = layers.get(g).slice();
      const baseRank = {}; baseOrder.forEach((pid,i)=>baseRank[pid]=i);
      const rowPeople = new Set(baseOrder);
      const spouseGraph = new Map(); for (const pid of baseOrder) spouseGraph.set(pid,new Set());
      for (const fam of Object.values(families)) {
        const spouses = fam.spouses.filter(p=>rowPeople.has(p));
        for (let i=0;i<spouses.length;i++) for (let j=i+1;j<spouses.length;j++){ spouseGraph.get(spouses[i]).add(spouses[j]); spouseGraph.get(spouses[j]).add(spouses[i]); }
      }
      const childGroups = [];
      for (const fam of Object.values(families)) {
        const kids = fam.children.filter(p=>rowPeople.has(p));
        if (kids.length > 1) childGroups.push(kids.slice().sort((a,b)=>cmpKey(birthSortKey(people[a]), birthSortKey(people[b]))));
      }

      const familyGraph = new Map(); for (const pid of baseOrder) familyGraph.set(pid, new Set(spouseGraph.get(pid)));
      for (const group of childGroups) for (const pid of group) for (const other of group) if (other!==pid) familyGraph.get(pid).add(other);

      function connectedComponents(graph, membersSet) {
        const result=[]; const visited=new Set();
        for (const pid of baseOrder) {
          if (!membersSet.has(pid) || visited.has(pid)) continue;
          const comp=[]; const stack=[pid]; visited.add(pid);
          while (stack.length) {
            const cur=stack.pop(); comp.push(cur);
            const linked = Array.from(graph.get(cur)||[]).filter(x=>membersSet.has(x) && !visited.has(x)).sort((a,b)=>baseRank[b]-baseRank[a]);
            for (const l of linked){ visited.add(l); stack.push(l); }
          }
          result.push(comp.slice().sort((a,b)=>baseRank[a]-baseRank[b]));
        }
        return result;
      }

      const blocks = [];
      for (const component of connectedComponents(familyGraph, rowPeople)) {
        if (component.length <= 8) blocks.push(component);
        else {
          for (const c of connectedComponents(spouseGraph, new Set(component))) blocks.push(c);
        }
      }
      const blockFor = {}; blocks.forEach((b,i)=>b.forEach(pid=>blockFor[pid]=i));
      const siblingBlockGroups = [];
      for (const group of childGroups) {
        const ordered=[]; for (const pid of group){ const bid=blockFor[pid]; if(ordered.length===0 || ordered[ordered.length-1]!==bid) ordered.push(bid); }
        if (ordered.length>1) siblingBlockGroups.push(ordered);
      }
      const blockEdges = new Map(); for (let i=0;i<blocks.length;i++) blockEdges.set(i,new Set());
      const internalChildEdges = new Map(); for (let i=0;i<blocks.length;i++) internalChildEdges.set(i,[]);
      for (const group of childGroups) {
        for (let i=0;i+1<group.length;i++) {
          const first=group[i], second=group[i+1];
          const fb=blockFor[first], sb=blockFor[second];
          if (fb===sb) internalChildEdges.get(fb).push([first,second]);
          else blockEdges.get(fb).add(sb);
        }
      }

      function blockOrder(blockId) {
        const members = blocks[blockId];
        const constraints = internalChildEdges.get(blockId) || [];
        if (members.length <= 8) {
          let best=null, bestScore=null;
          const edges=[];
          for (const first of members) for (const second of (spouseGraph.get(first)||[])) if (members.includes(second) && baseRank[first] < baseRank[second]) edges.push([first,second]);
          for (const candidate of permutations(members)) {
            const rank={}; candidate.forEach((pid,i)=>rank[pid]=i);
            if (constraints.some(([f,s])=>rank[f]>=rank[s])) continue;
            const distances = edges.map(([f,s])=>Math.abs(rank[f]-rank[s]));
            const score=[distances.filter(d=>d!==1).length, sum(distances), sum(members.map((pid,i)=>Math.abs(rank[pid]-i)))];
            if (bestScore===null || cmpKey(score,bestScore)<0){ best=candidate.slice(); bestScore=score; }
          }
          if (best) return best;
        }
        // topo fallback
        const predecessors = new Map(); for (const m of members) predecessors.set(m,new Set());
        for (const [f,s] of constraints) { if(predecessors.has(s)) predecessors.get(s).add(f); }
        const result=[]; const pending=new Set(members);
        while (pending.size) {
          const available = members.filter(pid=>pending.has(pid) && Array.from(predecessors.get(pid)||[]).every(p=>!pending.has(p)));
          if (!available.length) return members.slice();
          const selected = available.sort((a,b)=>baseRank[a]-baseRank[b])[0];
          result.push(selected); pending.delete(selected);
        }
        return result;
      }

      const indegree = new Map(); for (let i=0;i<blocks.length;i++) indegree.set(i,0);
      for (const targets of blockEdges.values()) for (const t of targets) indegree.set(t,(indegree.get(t)||0)+1);
      const ready = []; for (let i=0;i<blocks.length;i++) if ((indegree.get(i)||0)===0) ready.push(i);
      const orderedBlocks=[]; let activeGroup=null;
      while (ready.length) {
        let forced=null;
        if (activeGroup) {
          let [group,nextIndex]=activeGroup;
          while (nextIndex < group.length && orderedBlocks.includes(group[nextIndex])) nextIndex++;
          if (nextIndex < group.length && ready.includes(group[nextIndex])) forced = group[nextIndex];
          else activeGroup=null;
        }
        let selected;
        if (forced!==null) selected=forced;
        else {
          ready.sort((a,b)=>{
            const aa=[avg(blocks[a].map(pid=>baseRank[pid])), a];
            const bb=[avg(blocks[b].map(pid=>baseRank[pid])), b];
            return aa[0]-bb[0] || aa[1]-bb[1];
          });
          selected = ready[0];
        }
        ready.splice(ready.indexOf(selected),1);
        orderedBlocks.push(selected);
        if (activeGroup && selected===activeGroup[0][activeGroup[1]]) {
          let [group,nextIndex]=activeGroup; nextIndex++;
          activeGroup = nextIndex < group.length ? [group,nextIndex] : null;
        } else {
          activeGroup=null;
          for (const group of siblingBlockGroups){ const idx=group.indexOf(selected); if(idx>=0 && idx+1<group.length){ activeGroup=[group, idx+1]; break; } }
        }
        for (const t of (blockEdges.get(selected)||[])) { indegree.set(t, indegree.get(t)-1); if (indegree.get(t)===0) ready.push(t); }
      }
      const blockMembers = new Map(); for (let i=0;i<blocks.length;i++) blockMembers.set(i, blockOrder(i));
      let finalBlocks;
      if (orderedBlocks.length === blocks.length) {
        finalBlocks = orderedBlocks.slice();
        layers.set(g, finalBlocks.flatMap(bid=>blockMembers.get(bid)));
      } else {
        finalBlocks = Array.from({length:blocks.length},(_,i)=>i).sort((a,b)=>Math.min(...blocks[a].map(pid=>baseRank[pid])) - Math.min(...blocks[b].map(pid=>baseRank[pid])));
        layers.set(g, finalBlocks.flatMap(bid=>blockMembers.get(bid)));
      }
      const hasCouple = new Map();
      for (const [bid,members] of blockMembers.entries()) hasCouple.set(bid, members.some(pid => (spouseGraph.get(pid)||new Set()).size>0 && members.some(m=>m!==pid && (spouseGraph.get(pid)||new Set()).has(m))));
      // fix hasCouple accurately
      for (const [bid,members] of blockMembers.entries()) hasCouple.set(bid, members.some(pid => Array.from(spouseGraph.get(pid)||[]).some(x=>members.includes(x))));
      generationLayout.set(g, {blocks, childGroups, siblingBlockGroups, blockEdges, blockFor, blockMembers, baseRank, orderedBlocks: finalBlocks, hasCouple});
    }

    function gapAfter(level, first, second) {
      const layout = generationLayout.get(level);
      const fb = layout.blockFor[first], sb = layout.blockFor[second];
      if (fb !== sb && layout.hasCouple.get(fb) && layout.hasCouple.get(sb)) return gapX + coupleGapExtra;
      return gapX;
    }
    function rowWidth(level) {
      const ids = layers.get(level);
      let w = ids.length * boxW;
      for (let i=0;i+1<ids.length;i++) w += gapAfter(level, ids[i], ids[i+1]);
      return w;
    }
    function rowCenters(level) {
      const ids = layers.get(level);
      const centers={};
      const width=rowWidth(level);
      const canvasWidth = Math.max(...levels.map(l=>rowWidth(l)));
      let cursor = (canvasWidth - width)/2;
      for (let i=0;i<ids.length;i++) {
        const pid=ids[i]; centers[pid]=cursor + boxW/2; cursor += boxW;
        if (i+1<ids.length) cursor += gapAfter(level, pid, ids[i+1]);
      }
      return centers;
    }

    // Simple parent/child pull: reorder by average connected center while preserving block edges
    function reorderBlocks(level, priorities) {
      const layout = generationLayout.get(level);
      const edges = layout.blockEdges;
      const indegree = new Map(); for (let i=0;i<layout.blocks.length;i++) indegree.set(i,0);
      for (const targets of edges.values()) for (const t of targets) indegree.set(t,(indegree.get(t)||0)+1);
      const ready=[]; for (let i=0;i<layout.blocks.length;i++) if((indegree.get(i)||0)===0) ready.push(i);
      const ordered=[]; let activeGroup=null;
      while(ready.length){
        let forced=null;
        if(activeGroup){ let [group,nextIndex]=activeGroup; while(nextIndex<group.length && ordered.includes(group[nextIndex])) nextIndex++; if(nextIndex<group.length && ready.includes(group[nextIndex])) forced=group[nextIndex]; else activeGroup=null; }
        let selected;
        if (forced!==null) selected=forced;
        else { ready.sort((a,b)=> (priorities[a][0]-priorities[b][0]) || String(priorities[a][1]).localeCompare(String(priorities[b][1])) || (layout.baseRank[layout.blockMembers.get(a)[0]]-layout.baseRank[layout.blockMembers.get(b)[0]]) || a-b); selected=ready[0]; }
        ready.splice(ready.indexOf(selected),1); ordered.push(selected);
        if(activeGroup && selected===activeGroup[0][activeGroup[1]]){ let [group,nextIndex]=activeGroup; nextIndex++; activeGroup = nextIndex<group.length ? [group,nextIndex] : null; }
        else { activeGroup=null; for(const group of layout.siblingBlockGroups){ const idx=group.indexOf(selected); if(idx>=0 && idx+1<group.length){ activeGroup=[group,idx+1]; break; } } }
        for (const t of (edges.get(selected)||[])){ indegree.set(t,indegree.get(t)-1); if(indegree.get(t)===0) ready.push(t); }
      }
      if (ordered.length===layout.blocks.length) {
        layout.orderedBlocks = ordered;
        layers.set(level, ordered.flatMap(bid=>layout.blockMembers.get(bid)));
      }
    }

    for (let pass=0; pass<4; pass++) {
      for (let i=1;i<levels.length;i++){
        const level=levels[i], parentLevel=levels[i-1], parentX=rowCenters(parentLevel), cur=rowCenters(level), layout=generationLayout.get(level);
        const priorities={};
        for (const [bid,members] of layout.blockMembers.entries()){
          const linked=[]; const sigs=[];
          for(const pid of members){ const rel=Array.from(parents.get(pid)).filter(p=>parentX[p]!==undefined).map(p=>parentX[p]); if(rel.length){ linked.push(avg(rel)); sigs.push(Array.from(parents.get(pid)).sort().join(",")); } }
          priorities[bid]=[linked.length?avg(linked):avg(members.map(pid=>cur[pid])), sigs.sort().join("|")];
        }
        reorderBlocks(level, priorities);
      }
      for (let i=levels.length-2;i>=0;i--){
        const level=levels[i], childLevel=levels[i+1], childX=rowCenters(childLevel), cur=rowCenters(level), layout=generationLayout.get(level);
        const priorities={};
        for (const [bid,members] of layout.blockMembers.entries()){
          const linked=[]; const sigs=[];
          for(const pid of members){ const rel=Array.from(children.get(pid)).filter(c=>childX[c]!==undefined).map(c=>childX[c]); if(rel.length){ linked.push(avg(rel)); sigs.push(Array.from(children.get(pid)).sort().join(",")); } }
          priorities[bid]=[linked.length?avg(linked):avg(members.map(pid=>cur[pid])), sigs.sort().join("|")];
        }
        reorderBlocks(level, priorities);
      }
    }

    // place rows (simple: use rowCenters final; then pull toward connected relatives with isotonic pass)
    function isotonicFit(values, weights) {
      const pools=[];
      for (let i=0;i<values.length;i++){ pools.push([i,i+1,weights[i],values[i]*weights[i]]); while(pools.length>1){ const r=pools[pools.length-1], l=pools[pools.length-2]; if(l[3]/l[2] > r[3]/r[2]){ pools.pop(); pools.pop(); pools.push([l[0],r[1],l[2]+r[2],l[3]+r[3]]); } else break; } }
      const fitted = new Array(values.length).fill(0);
      for (const [s,e,w,ws] of pools){ const v=ws/w; for(let i=s;i<e;i++) fitted[i]=v; }
      return fitted;
    }
    function placeRow(level, targets) {
      const layout=generationLayout.get(level); const order=layout.orderedBlocks;
      const widths={}; for(const bid of order){ const m=layout.blockMembers.get(bid); widths[bid]=m.length*boxW + Math.max(0,m.length-1)*gapX; }
      const cumulative=[0];
      for(let i=0;i+1<order.length;i++){ const a=order[i],b=order[i+1]; const extra=(layout.hasCouple.get(a)&&layout.hasCouple.get(b))?coupleGapExtra:0; cumulative.push(cumulative[i] + widths[a]/2 + (gapX+extra) + widths[b]/2); }
      const desired=[], weights=[];
      const base=rowCenters(level);
      for(const bid of order){ const members=layout.blockMembers.get(bid); const linked=members.flatMap(pid=>targets[pid]||[]); if(linked.length){ desired.push(avg(linked)); weights.push(linked.length); } else { desired.push(avg(members.map(pid=>base[pid]))); weights.push(1); } }
      const fitted=isotonicFit(desired.map((t,i)=>t-cumulative[i]), weights);
      const centers=fitted.map((v,i)=>v+cumulative[i]);
      const result={};
      for(let i=0;i<order.length;i++){ const bid=order[i], center=centers[i], members=layout.blockMembers.get(bid); let x=center-widths[bid]/2; for(let j=0;j<members.length;j++){ result[members[j]]=x+boxW/2; x+=boxW; if(j+1<members.length) x+=gapX; } }
      return result;
    }

    let laidOut = {};
    for (const level of levels) laidOut[level]=rowCenters(level);
    for (let pass=0; pass<8; pass++) {
      for (let i=1;i<levels.length;i++){
        const parentLevel=levels[i-1], level=levels[i]; const targets={}; const pcent=laidOut[parentLevel];
        for (const fam of Object.values(families)){ const spouses=fam.spouses.filter(p=>pcent[p]!==undefined); const kids=fam.children.filter(p=>generationLayout.get(level).blockFor[p]!==undefined); if(!spouses.length||!kids.length) continue; const pc=avg(spouses.map(p=>pcent[p])); for(const c of kids){ (targets[c]=targets[c]||[]).push(pc); } }
        laidOut[level]=placeRow(level, targets);
      }
      for (let i=levels.length-2;i>=0;i--){
        const level=levels[i], childLevel=levels[i+1]; const targets={}; const ccent=laidOut[childLevel];
        for (const fam of Object.values(families)){ const spouses=fam.spouses.filter(p=>generationLayout.get(level).blockFor[p]!==undefined); const kids=fam.children.filter(p=>ccent[p]!==undefined); if(!spouses.length||!kids.length) continue; const fc=(Math.min(...kids.map(k=>ccent[k]))+Math.max(...kids.map(k=>ccent[k])))/2; for(const s of spouses){ (targets[s]=targets[s]||[]).push(fc); } }
        laidOut[level]=placeRow(level, targets);
      }
    }

    const allXs = [];
    for (const level of levels) for (const pid of layers.get(level)) { const cx=laidOut[level][pid]; allXs.push(cx-boxW/2); allXs.push(cx+boxW/2); }
    const minX = Math.min(...allXs), maxX = Math.max(...allXs);
    const marginX=100, marginY=100, titleH=95;
    const width = maxX-minX + 2*marginX;
    const height = 2*marginY + titleH + levels.length*boxH + (levels.length-1)*gapY;
    const positions = {};
    for (let row=0; row<levels.length; row++) {
      const g=levels[row]; const y=marginY + titleH + row*(boxH+gapY);
      for (const pid of layers.get(g)) positions[pid] = [laidOut[g][pid]-boxW/2 + (marginX-minX), y];
    }
    return {positions, layers, levels, boxW, boxH, gapY, marginX, marginY, titleH, width, height};
  }

  function buildSvg(people, families, title, rootName) {
    const L = computeLayout(people, families, rootName);
    const {positions, layers, levels, boxW, boxH, gapY, marginX, marginY, titleH, width, height} = L;
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${(width/96).toFixed(2)}in" height="${(height/96).toFixed(2)}in" viewBox="0 0 ${width} ${height}">`);
    out.push('<rect width="100%" height="100%" fill="#fbfaf6"/>');
    out.push('<style>text{font-family:Arial,"Noto Sans Hebrew",sans-serif;fill:#15263d}.name{font-size:24px;font-weight:600}.dates{font-size:16px;fill:#53657a}.gen{font-size:16px;font-weight:700;letter-spacing:1px;fill:#a57c38}.title{font-size:34px;font-weight:700}.sub,.legend{font-size:16px;fill:#53657a}.person-card{stroke:#344c68;stroke-width:2.5}.sex-male{fill:#e8f1fa}.sex-female{fill:#f7edf2}.sex-unspecified{fill:#fffdf7}.connector-underlay{fill:none;stroke:#fbfaf6;stroke-width:7;stroke-linecap:round;stroke-linejoin:round}.connector{fill:none;stroke:#718197;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}.divorced-union{stroke-dasharray:7 5}.family-event-label{font-size:13px;fill:#53657a;paint-order:stroke;stroke:#fbfaf6;stroke-width:5px;stroke-linejoin:round}.hub{fill:#718197;stroke:#fbfaf6;stroke-width:2}.childless-marker{fill:#fbfaf6;stroke:#718197;stroke-width:2.5}</style>');
    out.push(`<text class="title" x="${width/2}" y="50" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(title)}</text>`);
    out.push(`<text class="sub" x="${width/2}" y="78" text-anchor="middle">${Object.keys(people).length} people · ${Object.keys(families).length} family records</text>`);
    const legend=[["M","Male"],["F","Female"],["","Unspecified"]];
    const legendX = width/2 - 225;
    for (let i=0;i<legend.length;i++){ const [sex,label]=legend[i]; const cardClass=(SEX_COLORS[sex]||["unspecified"])[0]; const x=legendX+i*150; out.push(`<rect x="${x}" y="111" width="20" height="20" rx="5" class="sex-${cardClass}" stroke="#344c68" stroke-width="1.5"/>`); out.push(`<text class="legend" x="${x+137}" y="127" text-anchor="end" direction="ltr">${label}</text>`); }
    for (let row=0; row<levels.length; row++){ const g=levels[row]; const y=marginY + titleH + row*(boxH+gapY); const label = g<0?"Ancestors":(g>0?"Descendants":"Home generation"); out.push(`<text class="gen" x="${marginX}" y="${y-17}">${esc(label)} · ${Math.abs(g)}</text>`); }

    // routeable family connectors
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

    function appendConnector(pathData, role, personRef, connectorClass) {
      out.push(`<path class="connector-underlay" d="${pathData}"/>`);
      const personAttr = personRef ? ` data-person-ref="${esc(personRef)}"` : "";
      const classAttr = connectorClass ? ` ${connectorClass}` : "";
      out.push(`<path class="connector${classAttr}" data-role="${role}"${personAttr} d="${pathData}"/>`);
    }

    // childless marriages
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
      for (let i=0;i<spouseIds.length;i++) appendConnector(`M ${spouseCenters[i]} ${spouseY+boxH} V ${laneY}`, "spouse-stem", spouseIds[i], "");
      appendConnector(`M ${Math.min(...spouseCenters)} ${laneY} H ${Math.max(...spouseCenters)}`, "spouse-bar", null, (family.divorced && !family.excluded_spouse) ? "divorced-union" : "");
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
        for (let i=0;i<route.spouses.length;i++) appendConnector(`M ${route.parentCenters[i]} ${parentY+boxH} V ${parentLaneY}`, "parent-stem", route.spouses[i], "");
        appendConnector(`M ${Math.min(...route.parentCenters)} ${parentLaneY} H ${Math.max(...route.parentCenters)}`, "spouse-bar", null, (family.divorced && !family.excluded_spouse) ? "divorced-union":"");
        const labels=[];
        const mDate=family.marriage_date||"", mPlace=family.marriage_place||"";
        if ((mDate||mPlace) && !family.excluded_spouse) labels.push("Married · " + [mDate,mPlace].filter(Boolean).join(" · "));
        if (family.divorced && !family.excluded_spouse) labels.push("Divorced" + (family.divorce_date ? ` · ${family.divorce_date}` : ""));
        let line=0;
        for (const label of labels) {
          // simple wrap by words ~36 chars
          const words = label.split(/\s+/); let cur="";
          const wrapped=[];
          for (const w of words){ const t=cur?cur+" "+w:w; if(t.length>36 && cur){ wrapped.push(cur); cur=w; } else cur=t; }
          if(cur) wrapped.push(cur);
          for (const w of wrapped){ const y = parentLaneY + 15 + line*15; const role = label.startsWith("Divorced") ? "divorce-label" : "marriage-label"; out.push(`<text class="family-event-label" data-role="${role}" data-family-ref="${esc(route.familyId)}" x="${route.parentCenter + 9}" y="${y}" text-anchor="start" direction="auto" unicode-bidi="plaintext">${esc(w)}</text>`); line++; }
        }
        appendConnector(`M ${route.parentCenter} ${parentLaneY} V ${childLaneY} H ${route.childCenter}`, "family-link", null, "");
        appendConnector(`M ${Math.min(...route.childCenters)} ${childLaneY} H ${Math.max(...route.childCenters)}`, "child-bar", null, "");
        for (let i=0;i<route.kids.length;i++) appendConnector(`M ${route.childCenters[i]} ${childLaneY} V ${childY}`, "child-stem", route.kids[i], "");
        out.push('</g>');
      }
    }

    // person cards
    for (const level of levels) {
      for (const pid of (layers.get(level)||[])) {
        const p = people[pid]; const [x,y] = positions[pid];
        const cardClass = (SEX_COLORS[p.sex]||["unspecified"])[0];
        out.push(`<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="14" data-person-ref="${esc(pid)}" data-sex="${esc(p.sex||"")}" class="person-card sex-${cardClass}"/>`);
        const name = p.name || pid;
        out.push(`<text class="name" x="${x+boxW/2}" y="${y+38}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(name)}</text>`);
        const dates=[]; if (p.birth) dates.push(`נ׳ ${p.birth}`); if (p.death) dates.push(`נפ׳ ${p.death}`);
        if (dates.length) out.push(`<text class="dates" x="${x+boxW/2}" y="${y+76}" text-anchor="middle" direction="rtl" unicode-bidi="plaintext">${esc(dates.join(" · "))}</text>`);
      }
    }
    out.push('</svg>');
    return {svg: out.join("\n"), peopleCount:Object.keys(people).length, familyCount:Object.keys(families).length, minLevel:Math.min(...levels), maxLevel:Math.max(...levels), positions, boxW, boxH, width, height};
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
    let m; while ((m = refRe.exec(svgText))) refs.push(m[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>'));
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
      const fid = gm[2].replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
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

  const api = {parseGedcom, validateGedcom, computeLayout, buildSvg, validateSvg, buildValidatedSvg, birthSortKey};
  if (typeof window !== 'undefined') {
    window.FamilyTree = api;
    const $ = (id)=>document.getElementById(id);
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
      const blob = new Blob([text], {type:"image/svg+xml;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url), 1000);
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
        const {built, validation, active, omitted} = buildValidatedSvg(people, families, $("title").value.trim() || "Family Tree", rootName, $("omitConflicts").checked);
        for (const fid of omitted) warnings.push(`Omitted invalid family ${fid} for this render; its connectors and event labels are excluded.`);
        lastSvg = built.svg;
        lastName = (file.name.replace(/\.ged$/i, "") || "family-tree") + ".svg";
        outputEl.innerHTML = lastSvg;
        applyZoom();
        let msg = `Rendered and validated SVG: ${built.peopleCount} people, ${Object.keys(active).length} family records, ${(built.maxLevel-built.minLevel+1)} generations, ${validation.relationships} connectors, ${validation.sibling_groups} sibling groups.`;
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
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
