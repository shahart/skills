/* GEDCOM parsing and reference validation. */
(() => {
  const FamilyTree = (typeof window !== 'undefined' ? (window.FamilyTree = window.FamilyTree || {}) : require('./core.js'));
  const {clean, normalizeName, parseExactGedcomDate, definitelyBefore, moreThanYearApart} = FamilyTree;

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
    const needle = normalizeName(rootName);
    if (!needle) return null;
    for (const [pid, person] of Object.entries(people)) if (normalizeName(person.name) === needle) return pid;
    return null;
  }

  Object.assign(FamilyTree, {parseGedcom, validateGedcom, resolveRootPerson});
  if (typeof module !== 'undefined' && module.exports) module.exports = FamilyTree;
})();
