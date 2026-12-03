# PLA-100 Product Definition (MBD · semantic PMI)

Model-based definition review of the **PLA-100 v3 modular precision linear axis**. The studio links structured characteristics (sizes, fits, geometric tolerances, reference dimensions) to the actual B-Rep faces of the published STEP assembly. It audits which faces carry a definition and exports the result as a semantic sidecar.

Live: <https://xallace.github.io/pla100-mbd-studio/> · Project page: [PLA-100 v3](https://xallace.github.io/pla-100.html) · Method lab: [ISO 16792 MBD Lab (TD-07)](https://xallace.github.io/iso16792-mbd-lab/)

## Views
1. **3D studio**: the 174 STEP solids, with section cuts, explode, saved orientations and an annotation plane. Click a face to query its `ADVANCED_FACE` ID, surface type, CAD radius and axis. Faces are coloured by status: source requirement, needs review, reference, local draft.
2. **Parts & BOM**: 21 positions with quantity, solid count, material and mass (total 4.608 kg), plus CSV export.
3. **Coverage audit**: distinct source faces per status and position, the open definition issues (drawing vs. CAD discrepancies), and the unresolved general specification.
4. **Definition & exchange**: each characteristic three ways: as a semantic record, as a graphical label only, and as a conceptual AP242 mapping. Exports: semantic JSON, inspection worksheet CSV and a printable review sheet. Local face-linked drafts can be authored, exported and imported.

## What it is not
- **Not a manufacturing release.** The source drawing names ISO 22081 and ISO 2768-mK together without an executable general rule, so faces without a callout stay *unlinked*. Nothing is filled in.
- **No AP242 output.** The original file is STEP AP214 and stays unchanged. The AP242 mapping is guidance and is marked *not verified*. So is the ISO 16792 summary.
- Drafts stay in the browser (`localStorage`, keyed to the STEP hash) until you export them.

## Data
| File | Content |
|---|---|
| `data/catalog.js` | `window.PLA_CATALOG`: parts, solids, 1,887 faces (ID, type, axis, radius, triangle range), 36 records (24 reference, 9 review, 3 specified), STEP excerpts |
| `data/mesh.js` | `window.PLA_MESH_GZ_B64`: tessellated geometry, gzip + base64 |
| `data/source-drawing.svg` | the published PLA-100 v3 drawing |

The geometry comes from [`PLA-100-00-00_Gesamtbaugruppe.step`](https://xallace.github.io/models/PLA-100-00-00_Gesamtbaugruppe.step) (SHA-256 `ed0abbb7…d023bdd`). Face references are valid only for these exact bytes. The STEP is linked, not copied. The catalog and tessellation were produced outside this repo; `tests/verify.mjs` checks them against the STEP.

## Run locally and check
The page loads the shared design files from the site root (`/fonts/`, `/design/`), as all xallace.github.io apps do. To run it locally, serve a clone of `xallace.github.io` as the root and mount this folder at `/pla100-mbd-studio/`. Opened directly as a file, the design styles are missing.

```bash
node tests/verify.mjs                     # 39 model and data checks
node tests/verify.mjs --step <file.step>  # same, with an explicit STEP path
```

The checks cover:
- the catalog against the STEP: hash, `ADVANCED_FACE` and `MANIFOLD_SOLID_BREP` IDs;
- that triangle ranges map 1:1 to faces;
- the record and face links;
- the audit counts (134 linked faces, 5 with a source requirement);
- the mass sum;
- the draft validation and import rules;
- the CSV formula guard;
- the page wiring.

By default, `verify.mjs` looks for the STEP in a sibling `xallace.github.io` clone. They test the app's own data and rules, not conformity with ISO 16792 or STEP AP242.

Options: `?canvas` forces the software renderer, which is the fallback when WebGL is unavailable.

## Credits
Project, drawing and geometry: Walter Lehn ([xallace](https://github.com/xallace)). Renderer: three.js r128 and OrbitControls (MIT), fflate (MIT); notices in `licenses/`. No CDN, telemetry or server.
