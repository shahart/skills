/* Person placement: generations, sibling ordering, and row positions. */
(() => {
  const FamilyTree = (typeof window !== 'undefined' ? (window.FamilyTree = window.FamilyTree || {}) : require('./gedcom.js'));
  const {fold, avg, sum, cmpKey, birthSortKey, resolveRootPerson} = FamilyTree;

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
    const rootMatched = anchor !== null;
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
    return {positions, layers, levels, boxW, boxH, gapY, marginX, marginY, titleH, width, height, rootId: root, rootMatched};
  }

  Object.assign(FamilyTree, {computeLayout});
  if (typeof module !== 'undefined' && module.exports) module.exports = FamilyTree;
})();
