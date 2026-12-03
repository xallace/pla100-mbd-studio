/* PLA-100 Product Definition Studio · model (no DOM).
   Associations between semantic records and source STEP faces, coverage audit, draft validation, exports.
   Loaded by index.html as a classic script and by tests/verify.mjs via createRequire. */
(function () {
  'use strict';

  const STATUS_NAME = {
    specified: 'Source requirement', review: 'Needs review', reference: 'Reference',
    draft: 'Local draft', unlinked: 'Unlinked'
  };
  /* audit classes in display order; a face linked by several records takes the first class in AUDIT_PRIORITY */
  const AUDIT_CLASSES = ['specified', 'review', 'reference', 'draft', 'unlinked'];
  const AUDIT_PRIORITY = ['specified', 'review', 'reference', 'draft'];
  /* order for records hit by a clicked face */
  const PICK_RANK = { specified: 0, review: 1, draft: 2, reference: 3 };
  const DRAFT_KINDS = {
    surface_note: 'Surface note', diameter_size: 'Diameter', flatness: 'Flatness',
    plane_offset: 'Plane offset', position: 'Position', parallelism: 'Parallelism'
  };
  const SURFACE_NAME = {
    PLANE: 'Plane', CYLINDRICAL_SURFACE: 'Cylinder', SPHERICAL_SURFACE: 'Sphere',
    CONICAL_SURFACE: 'Cone', B_SPLINE_SURFACE_WITH_KNOTS: 'B-spline surface'
  };

  const posText = pos => String(pos).padStart(2, '0');
  const typeName = type => SURFACE_NAME[type] || type;

  function indexCatalog(cat) {
    return {
      FACE: new Map(cat.faces.map(f => [f.id, f])),
      PART: new Map(cat.parts.map(p => [p.pos, p]))
    };
  }

  /* Does a record concern position pos (own scope, one of its faces, or a component target)? */
  function belongs(record, pos, FACE) {
    return record.scope === pos ||
      record.faces.some(id => FACE.get(id).pos === pos) ||
      Boolean(record.componentTargets && record.componentTargets.includes(pos));
  }

  /* Records shown for a context: assembly level (pos 0) shows records without scope. */
  function contextRecords(records, pos, solid, FACE) {
    return records.filter(r =>
      (pos ? belongs(r, pos, FACE) : !r.scope) &&
      (!solid || r.faces.some(id => FACE.get(id).solid === solid) || (!r.faces.length && r.scope === pos)));
  }

  /* Records that link a face, most binding first. */
  function recordsForFace(records, faceId) {
    return records.filter(r => r.faces.includes(faceId))
      .sort((a, b) => PICK_RANK[a.status] - PICK_RANK[b.status]);
  }

  /* Map faceId -> audit class for every linked face. */
  function faceClasses(records) {
    const out = new Map();
    for (const cls of AUDIT_PRIORITY) {
      for (const r of records) {
        if (r.status !== cls) continue;
        for (const id of r.faces) if (!out.has(id)) out.set(id, cls);
      }
    }
    return out;
  }

  /* Coverage audit: distinct faces per class, per position and in total (scope 0 = whole assembly). */
  function audit(cat, records, scope) {
    const assigned = faceClasses(records);
    const summary = Object.fromEntries(AUDIT_CLASSES.map(c => [c, { n: 0, area: 0 }]));
    const rows = [];
    for (const p of cat.parts) {
      if (scope && p.pos !== scope) continue;
      const counts = Object.fromEntries(AUDIT_CLASSES.map(c => [c, 0]));
      for (const f of cat.faces) {
        if (f.pos !== p.pos) continue;
        const cls = assigned.get(f.id) || 'unlinked';
        counts[cls]++;
        summary[cls].n++;
        summary[cls].area += f.area;
      }
      rows.push({ pos: p.pos, name: p.name, faceCount: p.faceCount, counts });
    }
    const total = AUDIT_CLASSES.reduce((s, c) => s + summary[c].n, 0);
    const area = AUDIT_CLASSES.reduce((s, c) => s + summary[c].area, 0);
    return { rows, summary, total, area, linked: total - summary.unlinked.n };
  }

  /* Record with resolved STEP targets (occurrence, solid, face, surface entity). */
  function semanticRecord(r, FACE, PART) {
    const targets = r.faces.map(id => {
      const f = FACE.get(id), p = PART.get(f.pos);
      return { position: p.pos, occurrence: `#${p.occurrence}`, solid: `#${f.solid}`, advanced_face: `#${id}`, surface_entity: `#${f.surfaceId}` };
    });
    const components = (r.componentTargets || []).map(pos => ({ position: pos, occurrence: `#${PART.get(pos).occurrence}` }));
    return Object.assign({}, r, { targets, componentTargets: components });
  }

  /* CSV with formula-injection guard (cells starting with = + - @ tab CR get a leading apostrophe). */
  function csvCell(cell) {
    let value = String(cell == null ? '' : cell);
    if (typeof cell === 'string' && /^[=+\-@\t\r]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  }
  function csvText(rows) {
    return '﻿' + rows.map(cells => cells.map(csvCell).join(',')).join('\r\n');
  }

  function bomTable(cat) {
    return [
      ['Position', 'Source occurrence', 'Part or group', 'Specification', 'Qty per assembly', 'Occurrence qty', 'Solids', 'Faces', 'Material', 'Group mass (g)', 'Source volume (cm3)'],
      ...cat.parts.map(p => [p.pos, '#' + p.occurrence, p.name, p.standard, p.quantity, p.occurrenceQty, p.solids.length, p.faceCount, p.material, p.mass_g, p.volume_cm3])
    ];
  }

  const INSPECTION_STRATEGY = {
    flatness: 'Review mounting patches and common-zone intent; agree plane sampling.',
    diameter_size: 'Compare analytic nominal and drawing callout. Establish size evaluation before inspection.',
    surface_texture: 'Establish texture measurement conditions from an authoritative specification.',
    axis_spacing: 'Identify both referenced axes and assembly frame.',
    plane_offset: 'Identify both planar features; confirm the stated assembly condition.'
  };
  function inspectionTable(records) {
    const rows = records.map(r => [
      r.id, r.scope ? 'Position ' + posText(r.scope) : 'Assembly', r.status, r.kind, r.callout,
      r.measure && r.measure.value != null ? r.measure.value : '', r.measure && r.measure.unit ? r.measure.unit : '',
      (r.datumRefs || []).join('|'), r.faces.map(id => '#' + id).join(' '), r.source, r.note,
      r.status === 'review' ? 'HOLD: resolve source conflict before acceptance.'
        : r.status === 'draft' ? 'HOLD: draft requires review.'
          : INSPECTION_STRATEGY[r.kind] || 'Reference or supplier characteristic; no acceptance test is defined.'
    ]);
    return [['Record', 'Scope', 'Status', 'Characteristic', 'Callout', 'Value', 'Unit', 'Datum refs', 'AP214 face IDs', 'Evidence', 'Interpretation', 'Review action'], ...rows];
  }

  /* "#28518, 28525" -> [28518, 28525]; anything else -> NaN entries (rejected by cleanDraft). */
  function parseFaceList(text) {
    return String(text).split(/[,\s]+/).filter(Boolean).map(v => (/^#?\d+$/.test(v) ? Number(v.replace('#', '')) : NaN));
  }

  /* Validate and normalise a local draft. Throws Error with a user-facing message. */
  function cleanDraft(raw, FACE) {
    if (!raw || !/^D-[A-Z0-9-]{2,42}$/.test(raw.id) || !Object.prototype.hasOwnProperty.call(DRAFT_KINDS, raw.kind)) throw new Error('Unsupported draft ID or type.');
    if (typeof raw.title !== 'string' || !raw.title.trim() || raw.title.length > 90) throw new Error('A draft name is required (90 characters maximum).');
    if (!Array.isArray(raw.faces) || !raw.faces.length || raw.faces.length > FACE.size || raw.faces.some(id => !Number.isInteger(id) || !FACE.has(id))) throw new Error('Use existing source face IDs, separated by commas.');
    if (raw.kind !== 'surface_note' && (!raw.measure || typeof raw.measure.value !== 'number' || !Number.isFinite(raw.measure.value) || raw.measure.value < 0)) throw new Error('Enter a finite, non-negative value in mm.');
    const faces = [...new Set(raw.faces)];
    const positions = [...new Set(faces.map(id => FACE.get(id).pos))];
    const plane = ['XY', 'XZ', 'YZ'].includes(raw.annotationPlane) ? raw.annotationPlane : 'XY';
    const note = String(raw.note == null ? '' : raw.note).trim().slice(0, 1200);
    const datums = Array.isArray(raw.datumRefs) ? raw.datumRefs.map(s => String(s).slice(0, 24)).slice(0, 6) : [];
    const r = { id: raw.id, scope: positions.length === 1 ? positions[0] : 0, status: 'draft', kind: raw.kind, title: raw.title.trim(), faces, source: 'User-authored local draft · not released', note, datumRefs: datums, annotationPlane: plane };
    if (raw.kind !== 'surface_note') r.measure = { role: ['flatness', 'position', 'parallelism'].includes(raw.kind) ? 'draft tolerance' : 'draft nominal', value: raw.measure.value, unit: 'mm' };
    r.callout = r.measure ? `${DRAFT_KINDS[r.kind]} · ${r.measure.value} mm${datums.length ? ' | ' + datums.join(' | ') : ''}` : 'Local surface note';
    return r;
  }

  /* Merge an imported draft file into the current drafts; refuses a foreign source revision or conflicts. */
  function mergeDrafts(current, incoming, sourceSha256, FACE) {
    if (!incoming || incoming.schema !== 'pla100-drafts/1' || incoming.sourceSha256 !== sourceSha256) throw new Error('Draft file does not match this source revision or schema.');
    if (!Array.isArray(incoming.drafts) || incoming.drafts.length > 5000) throw new Error('Invalid draft collection.');
    const merged = new Map(current.map(r => [r.id, r]));
    for (const raw of incoming.drafts) {
      const rec = cleanDraft(raw, FACE);
      if (merged.has(rec.id) && JSON.stringify(merged.get(rec.id)) !== JSON.stringify(rec)) throw new Error(`Draft ${rec.id} conflicts with the existing local record; nothing was imported.`);
      merged.set(rec.id, rec);
    }
    return { drafts: [...merged.values()], added: merged.size - current.length };
  }

  const api = {
    STATUS_NAME, AUDIT_CLASSES, DRAFT_KINDS, posText, typeName, indexCatalog, belongs, contextRecords,
    recordsForFace, faceClasses, audit, semanticRecord, csvCell, csvText, bomTable, inspectionTable,
    parseFaceList, cleanDraft, mergeDrafts
  };
  if (typeof module !== 'undefined') module.exports = api; else window.PLAModel = api;
})();
