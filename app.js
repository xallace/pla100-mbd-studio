/* PLA-100 Product Definition Studio · UI.
   Data: window.PLA_CATALOG (data/catalog.js), geometry: data/mesh.js, logic: model.js (PLAModel), 3D: viewer.js. */
"use strict";
const state = { tab: 'studio', pos: 0, solid: 0, record: 'A-01', face: 27964, isolated: false, exchangeMode: 'semantic', tour: -1 };
const storeKey = `pla100:pmi-drafts:1:${MODEL.sourceSha256}`;
const CHIP = { specified: 'ok', review: 'warn', reference: 'info', draft: 'draft', unlinked: '' };
const LABS = {
  datum: ['TD-02 · datum systems', 'https://xallace.github.io/iso5459-datum-lab/'],
  fit: ['TD-03 · size and ISO 286 fits', 'https://xallace.github.io/iso14405-banana-shaft/'],
  stack: ['TD-08 · tolerance stack-up', 'https://xallace.github.io/tolerance-stack-lab/']
};
let drafts = [], viewer = null, editing = null, faceOptionsKey = '', toastTimer = 0, storageUsable = true;
const allRecords = () => MODEL.records.concat(drafts);
const getRecord = key => allRecords().find(r => r.id === key);
const selectedRecord = () => getRecord(state.record);
const options = (pairs, value) => pairs.map(([key, label]) => `<option value="${esc(key)}"${String(key) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
const partOptions = label => [[0, label], ...MODEL.parts.map(p => [p.pos, `${posText(p.pos)} · ${p.name}`])];
const belongs = (record, pos) => PLAModel.belongs(record, pos, FACE);
const chip = status => `<span class="chip ${CHIP[status] || ''}">${esc(statusName[status] || status)}</span>`;

function message(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
function currentFaces() {
  return MODEL.faces.filter(f => (!state.pos || f.pos === state.pos) && (!state.solid || f.solid === state.solid));
}
function contextRecords() {
  return PLAModel.contextRecords(allRecords(), state.pos, state.solid, FACE);
}
/* links to the portfolio labs that explain the concept behind a record */
function relatedLabs(rec) {
  const out = [];
  if (rec.datumRefs?.length || rec.datumFeature) out.push(LABS.datum);
  if (rec.fit || ['diameter_size', 'register_fit', 'shaft_fit'].includes(rec.kind)) out.push(LABS.fit, LABS.stack);
  return out;
}
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === `view-${tab}`));
  document.querySelectorAll('[data-tab]').forEach(el => {
    const current = el.dataset.tab === tab;
    el.classList.toggle('active', current);
    el.setAttribute('aria-selected', current ? 'true' : 'false');
  });
  if (tab === 'studio' && viewer) { viewer.resize(); viewer.request(); }
  if (tab === 'bom') renderBOM();
  if (tab === 'audit') renderAudit();
  if (tab === 'exchange') renderExchange(true);
}
function openContext(pos, isolate = Boolean(pos), recordId = null, solid = 0) {
  state.pos = pos;
  state.isolated = Boolean(pos && isolate);
  state.solid = state.isolated ? solid : 0;
  $('section').value = 'off';
  $('explode').value = 0;
  $('explodeOut').value = '0%';
  $('registerFilter').value = 'all';
  if (viewer) {
    viewer.setSection('off');
    viewer.setExplosion(0);
    viewer.setScope(state.isolated ? pos : 0, state.solid);
  }
  const available = contextRecords();
  const record = recordId ? getRecord(recordId) : available.find(r => r.scope === pos) || available[0];
  state.record = record?.id || '';
  state.face = record?.faces.find(id => (!state.pos || FACE.get(id).pos === state.pos) && (!state.solid || FACE.get(id).solid === state.solid)) || (!record ? currentFaces()[0]?.id : 0) || 0;
  syncInspector();
}
function pickFace(id) {
  const f = FACE.get(id);
  if (!f) return;
  state.pos = f.pos;
  state.face = id;
  const hits = PLAModel.recordsForFace(allRecords(), id);
  if (!hits.find(r => r.id === state.record)) state.record = hits[0]?.id || '';
  syncInspector();
}
function chooseRecord(id) {
  const rec = getRecord(id);
  if (!rec) return;
  if (state.isolated && (!belongs(rec, state.pos) || (state.solid && rec.faces.length && !rec.faces.some(fid => FACE.get(fid).solid === state.solid)))) {
    openContext(rec.scope, Boolean(rec.scope), id);
    return;
  }
  state.record = id;
  const visible = rec.faces.filter(fid => (!state.pos || FACE.get(fid).pos === state.pos) && (!state.solid || FACE.get(fid).solid === state.solid));
  if (!rec.faces.includes(state.face) || !visible.includes(state.face)) state.face = visible[0] || (!state.isolated ? rec.faces[0] : 0) || 0;
  syncInspector();
}
function showRecord(id) {
  const r = getRecord(id);
  if (!r) return;
  setTab('studio');
  openContext(r.scope, Boolean(r.scope), id);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function syncInspector() {
  const part = PART.get(state.pos), rec = selectedRecord(), face = FACE.get(state.face);
  $('contextSel').value = state.pos;
  $('isolateBtn').textContent = state.isolated ? 'Show in assembly' : 'Isolate position';
  $('isolateBtn').disabled = !state.pos;
  $('frameBtn').disabled = !(state.face || rec?.faces.length || part);
  $('explode').disabled = state.isolated;
  $('bodyField').hidden = !state.isolated || !part || part.solids.length === 1;
  if (!$('bodyField').hidden) {
    const rows = [[0, `All ${part.solids.length} solids`], ...part.solids.map((mid, i) => {
      const m = MODEL.meshes[mid]; return [m.solid, `Body ${String(i + 1).padStart(2, '0')} · #${m.solid} · ${m.faces.length} faces`];
    })];
    $('bodySel').innerHTML = options(rows, state.solid);
  }
  $('viewScope').textContent = state.solid ? `POS ${posText(state.pos)} · SOLID #${state.solid}` : state.isolated ? `ISOLATED · POS ${posText(state.pos)}` : 'ASSEMBLY · 21 POSITIONS';
  const specifics = part ? `<details class="part-details"><summary>Pos ${posText(part.pos)} · ${esc(part.material)} · ${nice(part.mass_g, 1)} g</summary><div><b>${esc(part.standard)}</b><br>${esc(part.desc)}<br><span>${esc(part.quantity)} · ${part.solids.length} solids · ${part.faceCount} faces · occurrence #${part.occurrence}</span></div></details>` : '';
  if (rec) {
    const labs = relatedLabs(rec);
    const learn = labs.length ? `<p class="learn-links">Background: ${labs.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${esc(t)} ↗</a>`).join(' · ')}</p>` : '';
    $('recordDetail').innerHTML = `<div class="rec-heading"><span class="kicker">${esc(rec.id)}</span>${chip(rec.status)}</div><h3 class="rec-title">${esc(rec.title)}</h3><div class="callout">${esc(rec.callout)}</div><p class="rec-note">${esc(rec.note)}</p><div class="evidence">${esc(rec.source)}<br>${rec.faces.length ? `${rec.faces.length} linked source face${rec.faces.length === 1 ? '' : 's'}` : 'Component-level note · no face tolerance'} · ${esc(rec.annotationPlane || 'XY')} annotation plane</div>${learn}${specifics}${rec.status === 'draft' ? '<button class="text-btn" id="editDraftBtn" type="button">Edit this draft →</button>' : ''}`;
    if ($('editDraftBtn')) $('editDraftBtn').onclick = () => draftEditor(rec);
  } else {
    $('recordDetail').innerHTML = `<div class="rec-heading">${chip('unlinked')}</div><h3 class="rec-title">No characteristic assigned</h3><p class="rec-note">This surface is present in the source B-Rep. No requirement has been invented for it. Inspect its geometry below or author a local draft.</p>${specifics}`;
  }
  const key = `${state.pos}:${state.solid}`;
  if (faceOptionsKey !== key) {
    const choices = [[0, '— Select a source face —'], ...currentFaces().map(f => [f.id, `#${f.id} · ${typeName(f.type)} · Pos ${posText(f.pos)}`])];
    $('faceSel').innerHTML = options(choices, state.face);
    faceOptionsKey = key;
  }
  $('faceSel').value = state.face || 0;
  if (face) {
    const size = face.type === 'CYLINDRICAL_SURFACE' ? ` · CAD Ø${nice(2 * face.radius, 4)} mm` : '';
    const related = allRecords().filter(r => r.faces.includes(face.id));
    $('faceDetail').innerHTML = `<div class="face-data"><b>#${face.id}</b> · ${typeName(face.type)}${size}<br>Solid #${face.solid} · surface #${face.surfaceId}${face.axis ? `<br>Axis (${face.axis.map(v => nice(v, 3)).join(', ')})` : ''}</div>${related.length ? `<div class="related-links">${related.map(r => `<button class="mini-btn" type="button" data-record="${esc(r.id)}" title="${esc(r.title)}">${esc(r.id)}</button>`).join('')}</div>` : ''}`;
  } else $('faceDetail').innerHTML = '<div class="face-data">Component-level selection. Choose a face for a geometric query.</div>';
  $('draftBtn').disabled = !face;
  let list = contextRecords();
  const filter = $('registerFilter').value;
  list = list.filter(r => filter === 'all' || filter === r.status);
  $('registerCount').textContent = `${list.length} RECORD${list.length === 1 ? '' : 'S'}`;
  $('registerSubtitle').textContent = part ? `Position ${posText(part.pos)} · ${part.name} · own characteristics and associated assembly interfaces` : 'Assembly interfaces · select a position to see its own characteristics.';
  $('recordList').innerHTML = list.length ? list.map(r => `<button type="button" data-record="${esc(r.id)}" class="record-card ${esc(r.status)}-card ${r.id === state.record ? 'selected' : ''}"><small>${esc(r.id)} / ${esc(statusName[r.status]).toUpperCase()}</small><b>${esc(r.title)}</b><em>${esc(r.callout)}</em></button>`).join('') : '<p class="empty">No records match this filter or solid. The faces remain available for inspection.</p>';
  if (viewer) {
    viewer.select(rec, state.face);
    const extras = state.pos ? contextRecords().filter(r => r.scope === state.pos) : ['A-01', 'A-02', 'A-04'].map(getRecord);
    const labels = [...new Map([...(rec ? [rec] : []), ...extras].map(r => [r.id, r])).values()];
    viewer.setTags(labels.slice(0, state.pos ? 2 : 3));
  }
}
function renderBOM() {
  const term = $('bomSearch').value.toLowerCase().trim(), family = $('familySel').value;
  const list = MODEL.parts.filter(p => (family === 'all' || family === p.family) && `${posText(p.pos)} ${p.name} ${p.material} ${p.standard} ${p.family}`.toLowerCase().includes(term));
  $('bomCount').textContent = `${list.length} OF 21 POSITIONS`;
  $('bomRows').innerHTML = list.length ? list.map(p => `<tr><td class="partnum">${posText(p.pos)}</td><td><i class="swatch" style="background:${esc(p.color)}"></i><b>${esc(p.name)}</b><small>${esc(p.standard)}</small></td><td>${esc(p.quantity)}</td><td class="num">${p.solids.length}</td><td>${esc(p.material)}</td><td class="num">${p.mass_g.toFixed(1)}</td><td><button class="mini-btn" type="button" data-open-part="${p.pos}" aria-label="Open position ${p.pos}">Open ↗</button></td></tr>`).join('') : '<tr><td colspan="7">No matching positions.</td></tr>';
}
function renderAudit() {
  const scope = Number($('auditScope').value);
  const result = PLAModel.audit(MODEL, allRecords(), scope);
  const classes = PLAModel.AUDIT_CLASSES;
  $('auditRows').innerHTML = result.rows.map(row => `<tr><td><button class="text-btn" type="button" data-open-part="${row.pos}">${posText(row.pos)} · ${esc(row.name)}</button></td><td class="num">${row.faceCount}</td>${classes.map(c => `<td class="num">${row.counts[c]}</td>`).join('')}</tr>`).join('');
  const { summary, total, area } = result;
  $('auditSummary').innerHTML = `<div class="audit-stats"><div><strong>${nice(total, 0)}</strong><small>source faces</small></div><div><strong>${nice(result.linked, 0)}</strong><small>with any face link</small></div><div><strong>${summary.specified.n}</strong><small>with a retained source requirement</small></div></div><div class="bar" role="img" aria-label="Distinct face counts by definition status">${classes.map(c => `<i style="width:${100 * summary[c].n / total}%;background:${statusColor[c]}"></i>`).join('')}</div><div class="legend">${classes.map(c => `<span><i style="background:${statusColor[c]}"></i>${statusName[c]} ${nice(summary[c].n, 0)}</span>`).join('')}</div><p class="audit-note">Approximate tessellated area carrying a source requirement: ${nice(summary.specified.area, 0)} of ${nice(area, 0)} mm² (${nice(100 * summary.specified.area / area, 2)}%). This is an association statistic, not a completeness or conformity verdict.</p>`;
  const issues = MODEL.records.filter(r => r.status === 'review' && (!scope || belongs(r, scope)));
  const general = '<div class="issue-item note"><span class="kicker">GENERAL</span><div><strong>Unresolved general specification</strong><p>ISO 22081 / ISO 2768-mK are named together without an executable general rule. Untargeted faces stay unlinked.</p></div><button class="mini-btn" type="button" data-go="exchange">Read basis ↗</button></div>';
  $('issueList').innerHTML = (issues.map(r => `<div class="issue-item warn"><span class="kicker">${esc(r.id)}</span><div><strong>${esc(r.title)}</strong><p class="callout-line">${esc(r.callout)}</p></div><button class="mini-btn" type="button" data-show-record="${esc(r.id)}">Inspect ↗</button></div>`).join('') || '<div class="issue-item"><span></span><p>No position-specific conflict is recorded here. Absence of a flag is not approval.</p></div>') + general;
}
function renderExchange(followSelection = false) {
  const list = allRecords();
  const prior = $('exchangeSel').value;
  const id = (followSelection && selectedRecord()) ? state.record : (list.find(r => r.id === prior) ? prior : 'A-01');
  $('exchangeSel').innerHTML = options(list.map(r => [r.id, `${r.id} · ${r.title}`]), id);
  const rec = getRecord(id);
  $('semanticBtn').setAttribute('aria-pressed', state.exchangeMode === 'semantic');
  $('graphicalBtn').setAttribute('aria-pressed', state.exchangeMode === 'graphical');
  $('apPreviewBtn').setAttribute('aria-pressed', state.exchangeMode === 'ap242');
  if (state.exchangeMode === 'semantic') {
    const example = PLAModel.semanticRecord(rec, FACE, PART);
    $('exchangeCode').textContent = JSON.stringify({ id: example.id, kind: example.kind, status: example.status, measure: example.measure, fit: example.fit, datums: example.datumRefs, plane: example.annotationPlane, targets: example.targets.length ? example.targets : example.componentTargets, source: example.source }, null, 2);
    $('exchangeHint').textContent = 'Actual local record. The full JSON export adds source identity, unit values, all targets, notes, occurrence IDs, surface types and the reverse face index.';
  } else if (state.exchangeMode === 'graphical') {
    $('exchangeCode').textContent = JSON.stringify({ presentation_label: rec.callout, annotation_plane: rec.annotationPlane || 'XY' }, null, 2);
    $('exchangeHint').textContent = 'A presentation-only label carries no B-Rep associations, typed tolerance, validation status or inspection interpretation. The on-screen appearance alone is not semantic PMI.';
  } else {
    const mappings = { flatness: 'FLATNESS_TOLERANCE → toleranced SHAPE_ASPECT', diameter_size: 'DIMENSIONAL_SIZE (diameter) + dimensional value; a specified fit uses LIMITS_AND_FITS', axis_spacing: 'DIMENSIONAL_LOCATION → two identified axes', plane_offset: 'DIMENSIONAL_LOCATION → two identified planar features', parallelism: 'PARALLELISM_TOLERANCE → resolved datum system', perpendicularity: 'PERPENDICULARITY_TOLERANCE → resolved datum system', coaxiality: 'Geometric tolerance → verified derived axes and datum system' };
    const trace = rec.faces.length ? MODEL.excerpts[rec.faces[0]] : 'No source ADVANCED_FACE is asserted for this component-level property.';
    $('exchangeCode').textContent = [`SOURCE AP214 · ${rec.id}`, trace, '', 'AP242 AUTHORING MAP · conceptual, not Part 21 output', rec.status === 'review' ? 'HOLD: resolve the noted source conflict first.' : rec.status === 'draft' ? 'HOLD: this draft has no release authority.' : rec.status === 'reference' ? 'REFERENCE ONLY: do not convert this into a tolerance without approval.' : 'Retained requirement: confirm the authoritative feature and release scope.', mappings[rec.kind] || 'Choose the appropriate representation for this characteristic; no tolerance entity is inferred.', rec.faces.length ? 'SHAPE_ASPECT → GEOMETRIC_ITEM_SPECIFIC_USAGE → target source geometry' : 'Component property → identified product occurrence', '', 'A production AP242 export requires schema-aware CAD authoring, entity remapping and an independent semantic round-trip.'].join('\n');
    $('exchangeHint').innerHTML = 'Mapping guidance only, not checked against the AP242 schema text <span class="chip not-verified">not verified</span>. No AP242 file or CMM program is produced. Reference: <a href="https://www.mbx-if.org/home/wp-content/uploads/2024/06/rec_pracs_pmi_v41.pdf" target="_blank" rel="noopener noreferrer">CAx-IF PMI recommended practices ↗</a>.';
  }
  $('storeState').textContent = `${drafts.length} local draft${drafts.length === 1 ? '' : 's'} in this session. ${storageUsable ? 'Browser storage available.' : 'Browser storage unavailable; export JSON before closing.'}`;
}
function download(name, blob) {
  const link = document.createElement('a'), url = URL.createObjectURL(blob);
  link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function exportJSON(name, data) { download(name, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); }
function exportCSV(name, rows) { download(name, new Blob([PLAModel.csvText(rows)], { type: 'text/csv;charset=utf-8' })); }

/* Printable review sheet: light print colours (DESIGN.md §7), opened as a downloaded HTML file. */
function reviewSheet() {
  if (!viewer) { message('The viewport is not ready yet.'); return; }
  viewer.camera.updateMatrixWorld(true);
  if (viewer.renderer) viewer.renderer.render(viewer.scene, viewer.camera);
  else viewer.softwareRender();
  viewer.overlays();
  const raster = viewer.canvas.toDataURL('image/png');
  const w = viewer.width, h = viewer.height, frame = viewer.host.getBoundingClientRect();
  const tags = viewer.tagEls.filter(el => !el.hidden).map(el => {
    const rect = el.getBoundingClientRect(), x = rect.left - frame.left, y = rect.top - frame.top;
    const cls = [...el.classList].find(c => statusColor[c]);
    return `<rect x="${x}" y="${y}" width="${rect.width}" height="${rect.height}" rx="3" fill="${ink.paper}" stroke="${statusColor[cls]}"/><text x="${x + 6}" y="${y + rect.height * 0.68}" font-family="monospace" font-size="10" fill="${statusColor[cls]}">${esc(el.textContent)}</text>`;
  });
  const view = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" aria-label="Current annotated 3D view"><rect width="100%" height="100%" fill="${ink.paper}"/><image width="${w}" height="${h}" href="${raster}"/>${$('leaders').innerHTML}${tags.join('')}</svg>`;
  const p = PART.get(state.pos), pos = p ? `P${posText(p.pos)}` : 'ASSEMBLY', solid = state.solid ? ` · Solid #${state.solid}` : '';
  const recs = p ? contextRecords() : allRecords();
  const bom = (p ? [p] : MODEL.parts).map(row => `<tr><td>${posText(row.pos)}</td><td>${esc(row.name)}<br><small>${esc(row.standard)}</small></td><td>${esc(row.quantity)}</td><td>${row.solids.length}</td><td>${esc(row.material)}</td><td>${row.mass_g.toFixed(1)}</td></tr>`).join('');
  const register = recs.map(r => `<tr><td>${esc(r.id)}<br><small>${statusName[r.status]}</small></td><td><b>${esc(r.title)}</b><br>${esc(r.callout)}<br><small>${esc(r.note)}</small></td><td>${r.faces.map(id => '#' + id).join(', ') || 'Component only'}<br><small>${esc(r.source)}</small></td></tr>`).join('');
  const label = p ? `${pos} · ${p.name}${solid}` : 'PLA-100-00-00 · Complete assembly';
  const sheet = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(label)} · Review sheet</title>
    <style>*{box-sizing:border-box}body{font:14px/1.45 Georgia,serif;color:#000;background:#fff;margin:0}main{max-width:1050px;margin:18px auto;padding:24px}header{border-bottom:2px solid #000;padding-bottom:10px}h1,h2{margin:.25em 0;font-weight:400}h1{font-size:25px}h2{font-size:18px}small,p{color:#333}aside{font:11px monospace;color:#333}svg{display:block;width:100%;max-height:500px;margin:10px 0}svg path{fill:none}table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0 20px}td,th{border:1px solid #999;text-align:left;padding:6px 8px;vertical-align:top}code{overflow-wrap:anywhere}button{float:right;padding:6px 10px}@media print{main{margin:0;padding:0}button{display:none}table{font-size:9pt}tr,svg,header{break-inside:avoid}thead{display:table-header-group}h2{break-after:avoid}@page{size:A4 landscape;margin:12mm}}</style>
    <main><header><button onclick="window.print()">Print / Save PDF</button><aside>PLA-100 v3 · PRODUCT DEFINITION · REVIEW COPY</aside><h1>${esc(label)}</h1><p>Source revision ${MODEL.revision} · millimetres · AP214 geometry + local semantic sidecar · not a manufacturing release.</p></header>${view}<aside>VIEW: ${esc($('stageMode').textContent)} · ${viewer.isolated ? 'Isolated' : 'Assembly context'} · projected leaders may identify internal faces. Display geometry is tessellated.</aside><h2>Bill of materials</h2><table><thead><tr><th>Pos.</th><th>Item / specification</th><th>Qty per assembly</th><th>Solids</th><th>Material</th><th>Group mass, g</th></tr></thead><tbody>${bom}</tbody></table><h2>Characteristic register</h2><table><thead><tr><th>ID / status</th><th>Definition &amp; interpretation</th><th>Source face IDs &amp; evidence</th></tr></thead><tbody>${register || '<tr><td colspan="3">No characteristic assigned to this solid.</td></tr>'}</tbody></table><p>Source: Walter Lehn, PLA-100 v3 (xallace.github.io/pla-100.html). Source hash: <code>${MODEL.sourceSha256}</code>. Unlinked faces have no assigned general rule; disputed callouts and drafts are not released tolerances.</p></main></html>`;
  download(`PLA-100-v3-${pos}${state.solid ? '-S' + state.solid : ''}-review.html`, new Blob([sheet], { type: 'text/html;charset=utf-8' }));
}
function semanticExport() {
  const recs = allRecords();
  const reverse = new Map();
  for (const r of recs) for (const id of r.faces) {
    if (!reverse.has(id)) reverse.set(id, []);
    reverse.get(id).push(r.id);
  }
  exportJSON('PLA-100-v3-semantic-review.json', {
    schema: MODEL.schema, revision: MODEL.revision, assembly: MODEL.assembly,
    authority: 'Review sidecar; not native STEP AP242, not a manufacturing release',
    source: { schema: 'AP214', url: MODEL.sourceUrl, sha256: MODEL.sourceSha256, units: 'mm', carriageX: MODEL.stepPoseX },
    coveragePolicy: 'Source requirements only; functional references, drafts and conflicts are not released tolerances.',
    positions: MODEL.parts.map(p => ({ position: p.pos, name: p.name, partOrKitQuantity: p.quantity, occurrenceQuantity: p.occurrenceQty, occurrenceEntity: p.occurrence, representationEntity: p.representation, solids: p.solids.map(mid => MODEL.meshes[mid].solid), material: p.material, mass_g: p.mass_g, sourceSpecification: p.standard })),
    characteristics: recs.map(r => PLAModel.semanticRecord(r, FACE, PART)),
    faceIndex: MODEL.faces.map(f => ({ advanced_face: f.id, position: f.pos, solid: f.solid, surface_entity: f.surfaceId, surface_type: f.type, axis: f.axis, origin: f.origin, radius_mm: f.radius, approx_mesh_area_mm2: f.area, records: reverse.get(f.id) || [] }))
  });
}
function restoreStore() {
  try {
    const existing = localStorage.getItem(storeKey);
    if (existing) drafts = JSON.parse(existing).map(r => PLAModel.cleanDraft(r, FACE));
  } catch (err) { storageUsable = false; message('Local draft storage could not be read. Export drafts as JSON to keep a copy.'); }
}
function saveStore() {
  try { localStorage.setItem(storeKey, JSON.stringify(drafts)); storageUsable = true; }
  catch (err) { storageUsable = false; message('Draft is in memory only. Export drafts before closing.'); }
}
function draftEditor(rec = null) {
  if (!rec && !state.face) return;
  editing = rec?.id || null;
  $('draftHeading').textContent = rec ? `Edit ${rec.id}` : 'New face-linked PMI draft';
  $('draftName').value = rec?.title || '';
  $('draftKind').value = rec?.kind || 'surface_note';
  $('draftValue').value = rec?.measure?.value ?? '';
  $('draftFaces').value = (rec?.faces || [state.face]).map(id => '#' + id).join(', ');
  $('draftDatums').value = (rec?.datumRefs || []).join(', ');
  $('draftNote').value = rec?.note || '';
  $('draftError').textContent = '';
  $('deleteDraft').hidden = !rec;
  $('draftDialog').showModal();
  $('draftName').focus();
}
function processDraft(e) {
  e.preventDefault();
  try {
    const ids = PLAModel.parseFaceList($('draftFaces').value);
    const id = editing || `D-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    const rec = PLAModel.cleanDraft({ id, kind: $('draftKind').value, title: $('draftName').value, faces: ids, measure: $('draftValue').value === '' ? null : { value: Number($('draftValue').value) }, datumRefs: $('draftDatums').value.split(',').map(s => s.trim()).filter(Boolean), note: $('draftNote').value, annotationPlane: selectedRecord()?.annotationPlane || 'XY' }, FACE);
    const ix = drafts.findIndex(r => r.id === id);
    if (ix < 0) drafts.push(rec); else drafts[ix] = rec;
    saveStore();
    $('draftDialog').close();
    openContext(rec.scope, Boolean(rec.scope), rec.id);
    if (storageUsable) message('Draft saved in this browser. The published source is unchanged.');
  } catch (err) { $('draftError').textContent = err.message; }
}
async function importDrafts(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 5000000) throw new Error('Draft file is too large.');
    const result = PLAModel.mergeDrafts(drafts, JSON.parse(await file.text()), MODEL.sourceSha256, FACE);
    drafts = result.drafts;
    saveStore(); syncInspector(); renderExchange();
    message(`${result.added} new draft${result.added === 1 ? '' : 's'} imported. ${storageUsable ? 'Stored in this browser.' : 'Export a backup before closing.'}`);
  } catch (err) { message(err.message); }
  e.target.value = '';
}
const tour = [
  ['Rail layout', 'Select A-01 to see the two corresponding rail axes and their 66 mm nominal spacing.', () => { setTab('studio'); openContext(0, false, 'A-01'); }],
  ['Per-part query', 'The table’s two Ø5 dowel bores carry the H7 source callout. Choose either STEP face to query its record.', () => { setTab('studio'); openContext(8, true, '08-D1'); if (viewer) { viewer.fit('top'); $('orientation').value = 'top'; } }],
  ['Resolve a discrepancy', 'The fixed bearing seat is modelled at Ø28.10, while the drawing specifies Ø28 H7. The audit keeps it under review.', () => { setTab('studio'); openContext(9, true, '09-D1'); if (viewer) { viewer.fit('end'); $('orientation').value = 'end'; } }],
  ['Definition coverage', 'Only source requirements count as specified; reference links and disputed dimensions stay separate.', () => { $('auditScope').value = 0; setTab('audit'); }],
  ['Semantic handoff', 'Compare the graphical label with the structured record. Export the records and the unchanged source STEP separately.', () => { state.record = '08-D1'; state.exchangeMode = 'semantic'; setTab('exchange'); }]
];
function tourStop(index) {
  if (index < 0 || index >= tour.length) { state.tour = -1; $('tourBanner').classList.add('hidden'); return; }
  state.tour = index;
  $('tourNumber').textContent = `Stop ${index + 1} / ${tour.length}`;
  $('tourTitle').textContent = tour[index][0];
  $('tourText').textContent = tour[index][1];
  $('tourPrev').disabled = index === 0;
  $('tourNext').textContent = index === tour.length - 1 ? 'Finish' : 'Next →';
  $('tourBanner').classList.remove('hidden');
  tour[index][2]();
}
function setup() {
  restoreStore();
  $('contextSel').innerHTML = options(partOptions('00 · Assembly interfaces'), 0);
  $('auditScope').innerHTML = options(partOptions('Whole assembly'), 0);
  $('familySel').innerHTML = options([['all', 'All subsystems'], ...[...new Set(MODEL.parts.map(p => p.family))].map(f => [f, f])], 'all');
  $('hashLine').textContent = `SHA-256  ${MODEL.sourceSha256}`;
  document.addEventListener('click', e => {
    const node = e.target.closest('button');
    if (!node) return;
    if (node.dataset.tab) setTab(node.dataset.tab);
    if (node.dataset.go) setTab(node.dataset.go);
    if (node.dataset.record) chooseRecord(node.dataset.record);
    if (node.dataset.showRecord) showRecord(node.dataset.showRecord);
    if (node.dataset.openPart) {
      setTab('studio'); openContext(Number(node.dataset.openPart), true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  $('contextSel').onchange = e => openContext(Number(e.target.value));
  $('bodySel').onchange = e => openContext(state.pos, true, null, Number(e.target.value));
  $('faceSel').onchange = e => { const id = Number(e.target.value); if (id) pickFace(id); else { state.face = 0; syncInspector(); } };
  $('registerFilter').onchange = syncInspector;
  $('isolateBtn').onclick = () => openContext(state.pos, !state.isolated, state.record);
  $('assemblyBtn').onclick = () => openContext(0, false);
  $('orientation').onchange = e => viewer?.fit(e.target.value);
  $('fitView').onclick = () => viewer?.fit();
  $('frameBtn').onclick = () => {
    if (!viewer) return;
    const ids = selectedRecord()?.faces || [];
    if (ids.length || state.face) viewer.fit(viewer.mode, ids.length ? ids : [state.face]);
    else if (state.pos) viewer.fit(viewer.mode, MODEL.faces.filter(f => f.pos === state.pos).map(f => f.id));
  };
  $('section').onchange = e => viewer?.setSection(e.target.value);
  $('explode').oninput = e => {
    $('explodeOut').value = `${e.target.value}%`;
    viewer?.setExplosion(Number(e.target.value));
  };
  $('explode').onchange = () => viewer?.fit();
  $('edgeToggle').onclick = () => {
    if (!viewer) return;
    viewer.showEdges = !viewer.showEdges;
    for (const item of viewer.items) item.outline.visible = viewer.showEdges;
    $('edgeToggle').setAttribute('aria-pressed', viewer.showEdges);
    viewer.request();
  };
  $('reviewSheetBtn').onclick = reviewSheet;
  $('labelToggle').onclick = () => { if (viewer) { viewer.showTags = !viewer.showTags; $('labelToggle').setAttribute('aria-pressed', viewer.showTags); viewer.request(); } };
  $('planeToggle').onclick = () => { if (viewer) { viewer.showPlane = !viewer.showPlane; $('planeToggle').setAttribute('aria-pressed', viewer.showPlane); viewer.request(); } };
  $('sheetBtn').onclick = () => $('sheetDialog').showModal();
  $('sheetClose').onclick = () => $('sheetDialog').close();
  $('bomSearch').oninput = renderBOM;
  $('familySel').onchange = renderBOM;
  $('auditScope').onchange = renderAudit;
  $('exchangeSel').onchange = () => renderExchange(false);
  for (const [id, mode] of [['semanticBtn', 'semantic'], ['graphicalBtn', 'graphical'], ['apPreviewBtn', 'ap242']]) $(id).onclick = () => { state.exchangeMode = mode; renderExchange(false); };
  $('bomExport').onclick = () => exportCSV('PLA-100-v3-BOM.csv', PLAModel.bomTable(MODEL));
  $('jsonExport').onclick = semanticExport;
  $('planExport').onclick = () => exportCSV('PLA-100-v3-inspection-review.csv', PLAModel.inspectionTable(allRecords()));
  $('draftBtn').onclick = () => draftEditor();
  $('draftClose').onclick = () => $('draftDialog').close();
  $('draftForm').onsubmit = processDraft;
  $('deleteDraft').onclick = () => {
    if (!editing || !confirm('Delete just this local draft? The published source will not change.')) return;
    drafts = drafts.filter(r => r.id !== editing); saveStore(); $('draftDialog').close(); openContext(state.pos, state.isolated); message('Local draft deleted.');
  };
  $('draftExport').onclick = () => exportJSON('PLA-100-v3-drafts.json', { schema: 'pla100-drafts/1', sourceSha256: MODEL.sourceSha256, drafts });
  $('draftImport').onchange = importDrafts;
  $('tourBtn').onclick = () => tourStop(0);
  $('tourNext').onclick = () => tourStop(state.tour + 1);
  $('tourPrev').onclick = () => tourStop(state.tour - 1);
  $('tourEnd').onclick = () => tourStop(-1);
  document.addEventListener('keydown', e => {
    if (state.tab !== 'studio' || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,textarea,select,dialog') || document.querySelector('dialog[open]')) return;
    const views = ['iso', 'top', 'front', 'end', 'bottom'];
    if (/^[1-5]$/.test(e.key)) { $('orientation').value = views[Number(e.key) - 1]; viewer?.fit($('orientation').value); }
    if (e.key.toLowerCase() === 'r') viewer?.fit();
    if (e.key.toLowerCase() === 'p') $('planeToggle').click();
    if (e.key.toLowerCase() === 's') { $('section').value = $('section').value === 'off' ? 'a' : 'off'; viewer?.setSection($('section').value); }
  });
  syncInspector();
  renderBOM();
  renderAudit();
  renderExchange();
}
setup();
unpackMesh().then(bytes => {
  viewer = new AxisViewer(bytes, pickFace, chooseRecord);
  if (state.isolated) viewer.setScope(state.pos, state.solid);
  syncInspector();
  document.documentElement.dataset.studioReady = 'true';
}).catch(err => {
  $('loader').textContent = '3D view unavailable: ' + err.message + '. The BOM, semantic records and exports remain accessible.';
  $('renderMode').textContent = 'Data-only view';
  console.error(err);
});
