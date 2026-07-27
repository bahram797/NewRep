import { useState, useEffect, useCallback, useRef } from "react";
import {
  MapPin, Plus, X, Layers, List, Grid3x3, Trash2, Loader2,
  Camera, Download, BookOpen, Filter, Check, Pencil, ChevronUp, ChevronDown,
  GitBranch, AlertTriangle, Ruler,
} from "lucide-react";

const C = {
  bg: "#17140F",
  panel: "#211C15",
  panel2: "#28221A",
  border: "#372F22",
  text: "#EFE9DD",
  muted: "#93876F",
  accent: "#8FA876",
  grid: "#2E2919",
  danger: "#D97B7B",
};
const mono = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace";
const sans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";

// Starting stratigraphic-unit set, ordered surface -> natural substrate.
// The list ORDER is the default "above" stratigraphic sequence; explicit
// relations (cuts / same-as) are layered on top of that in the Matrix view.
const DEFAULT_LAYERS = [
  { code: "SU-1", label: "Surface layer", color: "#B8965A", relations: [] },
  { code: "SU-2", label: "Upper cultural layer", color: "#C97C4A", relations: [] },
  { code: "SU-3", label: "Middle cultural layer", color: "#8FA876", relations: [] },
  { code: "SU-4", label: "Lower cultural layer", color: "#6E9FBD", relations: [] },
  { code: "SU-5", label: "Natural substrate", color: "#8B7BAE", relations: [] },
];
const LAYER_PALETTE = ["#B8965A", "#C97C4A", "#8FA876", "#6E9FBD", "#8B7BAE", "#D4A5A5", "#7BA098", "#A8956F", "#C9A66B", "#6B8FB0"];

const MATERIALS = ["Pottery", "Lithic/stone tool", "Bone", "Metal", "Structure/masonry", "Other"];
const PERIODS = ["Paleolithic", "Mesolithic", "Neolithic", "Chalcolithic", "Bronze Age", "Iron Age", "Historic", "Unknown"];
const RELATION_TYPES = [
  { value: "cuts", label: "cuts" },
  { value: "sameAs", label: "same as" },
];

const uid = () => Math.random().toString(36).slice(2, 10);

function catalogNumber(siteCode, index) {
  const year = new Date().getFullYear();
  return `${siteCode}-${year}-${String(index).padStart(3, "0")}`;
}

function computeElevation(datumElevation, depthCm, manualElevation) {
  if (manualElevation !== "" && manualElevation != null) return parseFloat(manualElevation);
  if (depthCm !== "" && depthCm != null && !isNaN(parseFloat(depthCm))) {
    return +(parseFloat(datumElevation) - parseFloat(depthCm) / 100).toFixed(2);
  }
  return null;
}

function resizeImageFile(file, maxDim = 240) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function exportCSV(finds) {
  const headers = ["Catalog No.", "Description", "Material", "Period", "Layer", "Square", "X(m)", "Y(m)", "Depth(cm)", "Elevation(m)", "Storage location", "Date logged"];
  const rows = finds.map((f) => [
    f.catalogNo, f.description, f.material, f.period, f.layer,
    squareLabel(f.squareCol, f.squareRow), f.xM, f.yM, f.depthCm, f.elevation, f.storageLocation, f.createdAt,
  ]);
  const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "catalog-export.csv"; a.click();
  URL.revokeObjectURL(url);
}

async function loadSite() {
  const defaults = { name: "Sample Site", gridSizeM: 5, cols: 6, rows: 5, datumElevation: 100, layers: DEFAULT_LAYERS };
  try {
    const r = await window.storage.get("site-config", false);
    const parsed = r ? JSON.parse(r.value) : {};
    const merged = { ...defaults, ...parsed };
    merged.layers = (merged.layers || DEFAULT_LAYERS).map((l) => ({ relations: [], ...l }));
    return merged;
  } catch { return defaults; }
}
async function saveSite(s) {
  try { await window.storage.set("site-config", JSON.stringify(s), false); } catch {}
}
async function loadFinds() {
  try {
    const r = await window.storage.get("finds", false);
    return r ? JSON.parse(r.value) : [];
  } catch { return []; }
}
async function saveFinds(f) {
  try { await window.storage.set("finds", JSON.stringify(f), false); } catch {}
}

function squareLabel(col, row) {
  return `${String.fromCharCode(65 + row)}${col + 1}`;
}

function filterFinds(finds, filters) {
  return finds.filter((f) =>
    (!filters.material || f.material === filters.material) &&
    (!filters.period || f.period === filters.period) &&
    (!filters.layer || f.layer === filters.layer)
  );
}

/** Small reusable click-twice-to-confirm delete button (window.confirm is
 * blocked inside sandboxed iframes, so we can't use the native dialog). */
function ConfirmDeleteButton({ onConfirm, size = 13, style }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 2500);
    return () => clearTimeout(t);
  }, [confirming]);

  if (confirming) {
    return (
      <button
        onClick={(e) => { e.stopPropagation(); onConfirm(); setConfirming(false); }}
        style={{ ...style, color: C.danger, display: "flex", alignItems: "center", gap: 3, fontSize: 10, fontFamily: mono, background: "transparent", border: "none", cursor: "pointer" }}
      >
        <AlertTriangle size={size - 2} /> confirm?
      </button>
    );
  }
  return (
    <button onClick={(e) => { e.stopPropagation(); setConfirming(true); }} style={{ ...style, background: "transparent", border: "none", color: C.muted, cursor: "pointer" }}>
      <Trash2 size={size} />
    </button>
  );
}

export default function ExcavationSiteManager() {
  const [site, setSite] = useState(null);
  const [finds, setFinds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("map"); // map | list | catalog | matrix
  const [visibleLayers, setVisibleLayers] = useState(DEFAULT_LAYERS.map((l) => l.code));
  const [placing, setPlacing] = useState(null);
  const [selectedFind, setSelectedFind] = useState(null);
  const [editingSite, setEditingSite] = useState(false);
  const [catalogFilters, setCatalogFilters] = useState({ material: "", period: "", layer: "" });

  const [editingLayer, setEditingLayer] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [addingLayer, setAddingLayer] = useState(false);
  const [newLayerDraft, setNewLayerDraft] = useState("");

  useEffect(() => {
    (async () => {
      const [s, f] = await Promise.all([loadSite(), loadFinds()]);
      setSite(s); setFinds(f); setLoading(false);
      setVisibleLayers(s.layers.map((l) => l.code));
    })();
  }, []);

  const persistFinds = useCallback((next) => { setFinds(next); saveFinds(next); }, []);
  const persistSite = useCallback((next) => { setSite(next); saveSite(next); }, []);

  const toggleLayer = (code) => {
    setVisibleLayers((v) => v.includes(code) ? v.filter((c) => c !== code) : [...v, code]);
  };

  const handleGridClick = (e, col, row) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    setPlacing({ col, row, xPct, yPct });
  };

  const confirmFind = (data) => {
    const siteCode = (site.name || "SITE").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "SITE";
    const elevation = computeElevation(site.datumElevation, data.depthCm, data.elevation);
    const f = {
      id: uid(),
      catalogNo: catalogNumber(siteCode, finds.length + 1),
      squareCol: placing.col, squareRow: placing.row,
      xPct: placing.xPct, yPct: placing.yPct,
      xM: (placing.col * site.gridSizeM + placing.xPct * site.gridSizeM).toFixed(2),
      yM: (placing.row * site.gridSizeM + placing.yPct * site.gridSizeM).toFixed(2),
      depthCm: data.depthCm, elevation, layer: data.layer, material: data.material,
      period: data.period, storageLocation: data.storageLocation, photo: data.photo || null,
      description: data.description, createdAt: new Date().toISOString(),
    };
    persistFinds([f, ...finds]);
    setPlacing(null);
  };

  const removeFind = (id) => { persistFinds(finds.filter((f) => f.id !== id)); setSelectedFind(null); };

  const layerInfo = (code) => (site.layers || DEFAULT_LAYERS).find((l) => l.code === code) || DEFAULT_LAYERS[0];

  const startAddLayer = () => { setNewLayerDraft(""); setAddingLayer(true); };
  const confirmAddLayer = () => {
    const label = newLayerDraft.trim();
    if (!label) { setAddingLayer(false); return; }
    const n = site.layers.length + 1;
    const color = LAYER_PALETTE[(n - 1) % LAYER_PALETTE.length];
    const newLayer = { code: `SU-${n}`, label, color, relations: [] };
    persistSite({ ...site, layers: [...site.layers, newLayer] });
    setVisibleLayers((v) => [...v, newLayer.code]);
    setAddingLayer(false);
  };

  const startRenameLayer = (code, currentLabel) => { setEditingLayer(code); setRenameDraft(currentLabel); };
  const confirmRenameLayer = () => {
    const label = renameDraft.trim();
    if (label) persistSite({ ...site, layers: site.layers.map((l) => l.code === editingLayer ? { ...l, label } : l) });
    setEditingLayer(null);
  };

  const removeLayer = (code) => {
    if (site.layers.length <= 1) return;
    persistSite({
      ...site,
      layers: site.layers.filter((l) => l.code !== code)
        .map((l) => ({ ...l, relations: (l.relations || []).filter((r) => r.target !== code) })),
    });
    setVisibleLayers((v) => v.filter((c) => c !== code));
  };

  const moveLayer = (code, dir) => {
    const idx = site.layers.findIndex((l) => l.code === code);
    const swapWith = idx + dir;
    if (swapWith < 0 || swapWith >= site.layers.length) return;
    const next = [...site.layers];
    [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
    persistSite({ ...site, layers: next });
  };

  const addRelation = (code, type, target) => {
    if (!target || target === code) return;
    persistSite({
      ...site,
      layers: site.layers.map((l) => l.code === code ? { ...l, relations: [...(l.relations || []), { type, target }] } : l),
    });
  };
  const removeRelation = (code, idx) => {
    persistSite({
      ...site,
      layers: site.layers.map((l) => l.code === code ? { ...l, relations: (l.relations || []).filter((_, i) => i !== idx) } : l),
    });
  };

  if (loading) {
    return (
      <div style={{ background: C.bg, color: C.muted, fontFamily: mono, display: "flex", alignItems: "center", gap: 8, padding: 40, justifyContent: "center" }}>
        <Loader2 size={16} className="animate-spin" /> loading site data…
      </div>
    );
  }

  const cellSize = 74;
  const gridWidthPx = site.cols * cellSize;
  const gridHeightPx = site.rows * cellSize;
  const visibleFinds = finds.filter((f) => visibleLayers.includes(f.layer));

  return (
    <div style={{ background: C.bg, color: C.text, fontFamily: sans, minHeight: 580, borderRadius: 8, border: `1px solid ${C.border}`, padding: 20, direction: "ltr" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
        <div>
          {editingSite ? (
            <input value={site.name} onChange={(e) => persistSite({ ...site, name: e.target.value })}
              onBlur={() => setEditingSite(false)} autoFocus style={{
                background: C.panel, border: `1px solid ${C.border}`, color: C.text, borderRadius: 4,
                padding: "4px 8px", fontSize: 16, fontFamily: sans, outline: "none",
              }} />
          ) : (
            <div onClick={() => setEditingSite(true)} style={{ fontSize: 18, fontWeight: 600, cursor: "text", display: "flex", alignItems: "center", gap: 8 }}>
              <MapPin size={16} color={C.accent} /> {site.name}
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6, flexWrap: "wrap" }}>
            <GridDimControl label="Columns" value={site.cols} onChange={(v) => persistSite({ ...site, cols: v })} />
            <GridDimControl label="Rows" value={site.rows} onChange={(v) => persistSite({ ...site, rows: v })} />
            <GridDimControl label="Square size (m)" value={site.gridSizeM} step={0.5} min={1} max={20} onChange={(v) => persistSite({ ...site, gridSizeM: v })} />
            <GridDimControl label={<span style={{ display: "flex", alignItems: "center", gap: 3 }}><Ruler size={11} /> Datum elev. (m)</span>} value={site.datumElevation} step={0.1} min={-1000} max={9000} onChange={(v) => persistSite({ ...site, datumElevation: v })} />
            <span style={{ fontFamily: mono, fontSize: 11, color: C.muted }}>{finds.length} finds logged</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setView("map")} style={tabStyle(view === "map")}><Grid3x3 size={13} /> Map</button>
          <button onClick={() => setView("list")} style={tabStyle(view === "list")}><List size={13} /> List</button>
          <button onClick={() => setView("catalog")} style={tabStyle(view === "catalog")}><BookOpen size={13} /> Catalog</button>
          <button onClick={() => setView("matrix")} style={tabStyle(view === "matrix")}><GitBranch size={13} /> Matrix</button>
        </div>
      </div>

      {/* Layer legend / editor */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
        <span style={{ fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 4 }}><Layers size={12} /> Layers:</span>
        {site.layers.map((l) => {
          const on = visibleLayers.includes(l.code);
          if (editingLayer === l.code) {
            return (
              <div key={l.code} style={{ display: "flex", alignItems: "center", gap: 4, background: C.panel2, border: `1px solid ${C.accent}`, borderRadius: 4, padding: "2px 4px" }}>
                <input autoFocus value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && confirmRenameLayer()}
                  style={{ background: "transparent", border: "none", color: C.text, fontSize: 11, outline: "none", width: 110 }} />
                <button onClick={confirmRenameLayer} style={{ background: "transparent", border: "none", color: C.accent, cursor: "pointer", padding: 0 }}><Check size={12} /></button>
                <button onClick={() => setEditingLayer(null)} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", padding: 0 }}><X size={12} /></button>
              </div>
            );
          }
          return (
            <div key={l.code} style={{
              display: "flex", alignItems: "center", gap: 4, fontSize: 11,
              background: on ? `${l.color}22` : "transparent",
              border: `1px solid ${on ? l.color : C.border}`, color: on ? C.text : C.muted,
              borderRadius: 4, padding: "3px 4px 3px 9px",
            }}>
              <button onClick={() => toggleLayer(l.code)} title={l.label} style={{ display: "flex", alignItems: "center", gap: 5, background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 11, padding: 0 }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: l.color }} />
                {l.code}
              </button>
              <button onClick={() => startRenameLayer(l.code, l.label)} title={`Rename "${l.label}"`} style={{ background: "transparent", border: "none", color: "inherit", opacity: 0.6, cursor: "pointer", padding: "0 2px", display: "flex" }}><Pencil size={10} /></button>
              {site.layers.length > 1 && (
                <button onClick={() => removeLayer(l.code)} title="Remove layer" style={{ background: "transparent", border: "none", color: "inherit", opacity: 0.6, cursor: "pointer", padding: "0 2px", display: "flex" }}><X size={10} /></button>
              )}
            </div>
          );
        })}
        {addingLayer ? (
          <div style={{ display: "flex", alignItems: "center", gap: 4, background: C.panel2, border: `1px solid ${C.accent}`, borderRadius: 4, padding: "2px 4px" }}>
            <input autoFocus value={newLayerDraft} onChange={(e) => setNewLayerDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && confirmAddLayer()}
              placeholder="Layer name…" style={{ background: "transparent", border: "none", color: C.text, fontSize: 11, outline: "none", width: 110 }} />
            <button onClick={confirmAddLayer} style={{ background: "transparent", border: "none", color: C.accent, cursor: "pointer", padding: 0 }}><Check size={12} /></button>
            <button onClick={() => setAddingLayer(false)} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", padding: 0 }}><X size={12} /></button>
          </div>
        ) : (
          <button onClick={startAddLayer} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, background: "transparent", border: `1px dashed ${C.border}`, color: C.accent, borderRadius: 4, padding: "3px 9px", cursor: "pointer" }}>
            <Plus size={11} /> Add layer
          </button>
        )}
      </div>

      {view === "map" && (
        <div style={{ display: "flex", gap: 16 }}>
          <div style={{ overflow: "auto", border: `1px solid ${C.border}`, borderRadius: 6, background: C.panel, padding: 12 }}>
            <svg width={gridWidthPx + 30} height={gridHeightPx + 30} style={{ display: "block" }}>
              {Array.from({ length: site.rows }).map((_, row) => (
                <text key={row} x={12} y={row * cellSize + cellSize / 2 + 5 + 20} fill={C.muted} fontSize="10" fontFamily={mono}>{String.fromCharCode(65 + row)}</text>
              ))}
              {Array.from({ length: site.cols }).map((_, col) => (
                <text key={col} x={col * cellSize + cellSize / 2 + 25} y={14} fill={C.muted} fontSize="10" fontFamily={mono} textAnchor="middle">{col + 1}</text>
              ))}
              <g transform="translate(25, 20)">
                {Array.from({ length: site.rows }).map((_, row) =>
                  Array.from({ length: site.cols }).map((_, col) => (
                    <foreignObject key={`${row}-${col}`} x={col * cellSize} y={row * cellSize} width={cellSize} height={cellSize}>
                      <div onClick={(e) => handleGridClick(e, col, row)} style={{ width: cellSize - 2, height: cellSize - 2, border: `1px solid ${C.grid}`, cursor: "crosshair", position: "relative", background: C.panel2 }} title={`Square ${squareLabel(col, row)}`} />
                    </foreignObject>
                  ))
                )}
                {visibleFinds.map((f) => {
                  const cx = f.squareCol * cellSize + f.xPct * cellSize;
                  const cy = f.squareRow * cellSize + f.yPct * cellSize;
                  return <circle key={f.id} cx={cx} cy={cy} r={5} fill={layerInfo(f.layer).color} stroke={C.bg} strokeWidth="1.5" style={{ cursor: "pointer" }} onClick={() => setSelectedFind(f)} />;
                })}
              </g>
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            {placing && <NewFindForm square={squareLabel(placing.col, placing.row)} layers={site.layers} datumElevation={site.datumElevation} onCancel={() => setPlacing(null)} onConfirm={confirmFind} />}
            {!placing && selectedFind && <FindDetail find={selectedFind} onClose={() => setSelectedFind(null)} onDelete={() => removeFind(selectedFind.id)} />}
            {!placing && !selectedFind && (
              <div style={{ color: C.muted, fontSize: 12, padding: 16, border: `1px dashed ${C.border}`, borderRadius: 6 }}>
                Click anywhere on the grid to log a new find. Click an existing point to view its details.
              </div>
            )}
          </div>
        </div>
      )}

      {view === "list" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {finds.length === 0 && <div style={{ color: C.muted, fontSize: 12 }}>No finds logged yet.</div>}
          {finds.map((f) => (
            <div key={f.id} style={{ display: "grid", gridTemplateColumns: "auto 1fr auto auto auto", gap: 12, alignItems: "center", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px" }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: layerInfo(f.layer).color }} />
              <div>
                <div style={{ fontSize: 12.5 }}>{f.description || f.material}</div>
                <div style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>
                  Square {squareLabel(f.squareCol, f.squareRow)} · X{f.xM}m Y{f.yM}m
                  {f.elevation != null && <> · elev. {f.elevation}m</>}
                  {f.depthCm && <> · depth {f.depthCm}cm</>}
                </div>
              </div>
              <span style={{ fontFamily: mono, fontSize: 10, color: C.muted }}>{f.material}</span>
              <span style={{ fontFamily: mono, fontSize: 10, color: layerInfo(f.layer).color, border: `1px solid ${layerInfo(f.layer).color}55`, borderRadius: 3, padding: "1px 6px" }}>{f.layer}</span>
              <ConfirmDeleteButton onConfirm={() => removeFind(f.id)} />
            </div>
          ))}
        </div>
      )}

      {view === "catalog" && (
        <CatalogView finds={finds} layers={site.layers} layerInfo={layerInfo} filters={catalogFilters} setFilters={setCatalogFilters}
          onExport={() => exportCSV(filterFinds(finds, catalogFilters))} onDelete={removeFind} />
      )}

      {view === "matrix" && (
        <MatrixView layers={site.layers} onMove={moveLayer} onAddRelation={addRelation} onRemoveRelation={removeRelation} />
      )}
    </div>
  );
}

function GridDimControl({ label, value, onChange, step = 1, min = 1, max = 30 }) {
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const dec = () => onChange(clamp(+(value - step).toFixed(2)));
  const inc = () => onChange(clamp(+(value + step).toFixed(2)));
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: C.muted }}>
      <span>{label}:</span>
      <button onClick={dec} style={stepBtnStyle}>−</button>
      <span style={{ fontFamily: mono, color: C.text, minWidth: 26, textAlign: "center" }}>{value}</span>
      <button onClick={inc} style={stepBtnStyle}>+</button>
    </div>
  );
}
const stepBtnStyle = { width: 18, height: 18, lineHeight: "16px", padding: 0, background: C.panel2, border: `1px solid ${C.border}`, color: C.text, borderRadius: 3, cursor: "pointer", fontSize: 12 };

function tabStyle(active) {
  return { display: "flex", alignItems: "center", gap: 5, fontSize: 12, background: active ? `${C.accent}22` : "transparent", border: `1px solid ${active ? C.accent : C.border}`, color: active ? C.accent : C.muted, borderRadius: 4, padding: "5px 10px", cursor: "pointer" };
}

function MatrixView({ layers, onMove, onAddRelation, onRemoveRelation }) {
  const [relTarget, setRelTarget] = useState({});
  const [relType, setRelType] = useState({});
  const boxH = 46, gapY = 34, boxW = 190;
  const positions = Object.fromEntries(layers.map((l, i) => [l.code, i * (boxH + gapY)]));

  // gather cuts/sameAs connectors
  const connectors = [];
  layers.forEach((l) => (l.relations || []).forEach((r) => {
    if (positions[r.target] == null) return;
    connectors.push({ from: l.code, to: r.target, type: r.type });
  }));

  return (
    <div>
      <div style={{ fontSize: 11, color: C.muted, marginBottom: 12, lineHeight: 1.6 }}>
        The stack order below <strong>is</strong> the stratigraphic sequence (top = latest/surface, bottom = earliest). Reorder with the arrows to match excavation observations. Use relations for intrusive/equivalence links a straight stack can't show — a pit <em>cutting</em> through earlier layers, or two contexts recorded separately that are actually the <em>same</em> deposit.
      </div>
      <div style={{ display: "flex", gap: 24 }}>
        <div style={{ position: "relative", width: boxW + 40, minHeight: layers.length * (boxH + gapY) }}>
          <svg width={boxW + 40} height={layers.length * (boxH + gapY)} style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
            {layers.slice(0, -1).map((l, i) => (
              <line key={`seq-${l.code}`} x1={boxW / 2 + 20} y1={positions[l.code] + boxH} x2={boxW / 2 + 20} y2={positions[layers[i + 1].code]} stroke={C.border} strokeWidth="2" />
            ))}
            {connectors.map((c, i) => {
              const y1 = positions[c.from] + boxH / 2, y2 = positions[c.to] + boxH / 2;
              const curve = 40 + (i % 3) * 18;
              return (
                <path key={i} d={`M ${boxW + 20} ${y1} C ${boxW + 20 + curve} ${y1}, ${boxW + 20 + curve} ${y2}, ${boxW + 20} ${y2}`}
                  fill="none" stroke={c.type === "cuts" ? C.danger : C.accent} strokeWidth="1.5"
                  strokeDasharray={c.type === "cuts" ? "4 3" : "1 3"} />
              );
            })}
          </svg>
          {layers.map((l, i) => (
            <div key={l.code} style={{
              position: "absolute", top: positions[l.code], left: 20, width: boxW, height: boxH,
              background: C.panel, border: `1px solid ${l.color}`, borderRadius: 6,
              display: "flex", alignItems: "center", gap: 8, padding: "0 10px",
            }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: l.color, flexShrink: 0 }} />
              <div style={{ flex: 1, overflow: "hidden" }}>
                <div style={{ fontFamily: mono, fontSize: 11, color: C.accent }}>{l.code}</div>
                <div style={{ fontSize: 11, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l.label}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <button disabled={i === 0} onClick={() => onMove(l.code, -1)} style={{ ...miniBtn, opacity: i === 0 ? 0.3 : 1 }}><ChevronUp size={11} /></button>
                <button disabled={i === layers.length - 1} onClick={() => onMove(l.code, 1)} style={{ ...miniBtn, opacity: i === layers.length - 1 ? 0.3 : 1 }}><ChevronDown size={11} /></button>
              </div>
            </div>
          ))}
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 11, color: C.muted, fontFamily: mono }}>RELATIONSHIPS</div>
          {layers.map((l) => (
            <div key={l.code} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: 10 }}>
              <div style={{ fontSize: 11, color: C.text, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: l.color }} /> {l.code} — {l.label}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: (l.relations || []).length ? 6 : 0 }}>
                {(l.relations || []).map((r, idx) => (
                  <span key={idx} style={{
                    display: "flex", alignItems: "center", gap: 4, fontSize: 10, fontFamily: mono,
                    color: r.type === "cuts" ? C.danger : C.accent, border: `1px solid ${r.type === "cuts" ? C.danger : C.accent}55`,
                    borderRadius: 3, padding: "2px 6px",
                  }}>
                    {r.type === "cuts" ? "cuts" : "= same as"} {r.target}
                    <button onClick={() => onRemoveRelation(l.code, idx)} style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", padding: 0, display: "flex" }}><X size={9} /></button>
                  </span>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <select value={relType[l.code] || "cuts"} onChange={(e) => setRelType({ ...relType, [l.code]: e.target.value })} style={{ ...inputStyle, width: "auto", fontSize: 11, padding: "4px 6px" }}>
                  {RELATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <select value={relTarget[l.code] || ""} onChange={(e) => setRelTarget({ ...relTarget, [l.code]: e.target.value })} style={{ ...inputStyle, width: "auto", fontSize: 11, padding: "4px 6px" }}>
                  <option value="">target layer…</option>
                  {layers.filter((o) => o.code !== l.code).map((o) => <option key={o.code} value={o.code}>{o.code}</option>)}
                </select>
                <button onClick={() => { onAddRelation(l.code, relType[l.code] || "cuts", relTarget[l.code]); setRelTarget({ ...relTarget, [l.code]: "" }); }}
                  disabled={!relTarget[l.code]} style={{
                    display: "flex", alignItems: "center", gap: 3, fontSize: 11, background: "transparent",
                    border: `1px dashed ${C.border}`, color: relTarget[l.code] ? C.accent : C.muted, borderRadius: 4, padding: "4px 8px",
                    cursor: relTarget[l.code] ? "pointer" : "default",
                  }}><Plus size={11} /> add</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
const miniBtn = { width: 16, height: 14, padding: 0, background: "transparent", border: "none", color: C.muted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" };

function CatalogView({ finds, layers, layerInfo, filters, setFilters, onExport, onDelete }) {
  const filtered = filterFinds(finds, filters);
  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 4 }}><Filter size={12} /> Filter:</span>
        <select value={filters.material} onChange={(e) => setFilters({ ...filters, material: e.target.value })} style={{ ...inputStyle, width: "auto" }}>
          <option value="">All materials</option>
          {MATERIALS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={filters.period} onChange={(e) => setFilters({ ...filters, period: e.target.value })} style={{ ...inputStyle, width: "auto" }}>
          <option value="">All periods</option>
          {PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={filters.layer} onChange={(e) => setFilters({ ...filters, layer: e.target.value })} style={{ ...inputStyle, width: "auto" }}>
          <option value="">All layers</option>
          {layers.map((l) => <option key={l.code} value={l.code}>{l.code}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: C.muted }}>{filtered.length} records</span>
        <button onClick={onExport} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, background: `${C.accent}22`, border: `1px solid ${C.accent}`, color: C.accent, borderRadius: 4, padding: "5px 10px", cursor: "pointer" }}><Download size={12} /> Export CSV</button>
      </div>

      {filtered.length === 0 && <div style={{ color: C.muted, fontSize: 12 }}>No records match this filter.</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 12 }}>
        {filtered.map((f) => (
          <div key={f.id} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, overflow: "hidden" }}>
            {f.photo ? <img src={f.photo} alt="" style={{ width: "100%", height: 110, objectFit: "cover", display: "block" }} />
              : <div style={{ width: "100%", height: 110, background: C.panel2, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted }}><Camera size={20} /></div>}
            <div style={{ padding: 10 }}>
              <div style={{ fontFamily: mono, fontSize: 10, color: C.accent, marginBottom: 3 }}>{f.catalogNo}</div>
              <div style={{ fontSize: 12.5, marginBottom: 6, minHeight: 32 }}>{f.description || "—"}</div>
              <div style={{ fontFamily: mono, fontSize: 9.5, color: C.muted, lineHeight: 1.7 }}>
                {f.material} · {f.period || "Unknown"}<br />
                Square {squareLabel(f.squareCol, f.squareRow)}{f.elevation != null && <> · elev. {f.elevation}m</>}<br />
                Storage: {f.storageLocation || "—"}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                <span style={{ fontFamily: mono, fontSize: 9, color: layerInfo(f.layer).color, border: `1px solid ${layerInfo(f.layer).color}55`, borderRadius: 3, padding: "1px 6px" }}>{f.layer}</span>
                <ConfirmDeleteButton size={12} onConfirm={() => onDelete(f.id)} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function NewFindForm({ square, layers, datumElevation, onCancel, onConfirm }) {
  const [depthCm, setDepthCm] = useState("");
  const [elevation, setElevation] = useState("");
  const [layer, setLayer] = useState(layers[0].code);
  const [material, setMaterial] = useState(MATERIALS[0]);
  const [period, setPeriod] = useState(PERIODS[0]);
  const [storageLocation, setStorageLocation] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef(null);

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    try { setPhoto(await resizeImageFile(file)); } catch {} finally { setPhotoBusy(false); }
  };

  const preview = computeElevation(datumElevation, depthCm, elevation);

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.accent}`, borderRadius: 6, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontFamily: mono, color: C.accent }}>New find — square {square}</span>
        <button onClick={onCancel} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer" }}><X size={14} /></button>
      </div>

      <Field label="Photo (optional)">
        <div onClick={() => fileRef.current?.click()} style={{ width: "100%", height: 90, borderRadius: 4, border: `1px dashed ${C.border}`, background: C.panel2, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", overflow: "hidden" }}>
          {photoBusy ? <Loader2 size={16} className="animate-spin" color={C.muted} />
            : photo ? <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : <span style={{ color: C.muted, fontSize: 11, display: "flex", alignItems: "center", gap: 5 }}><Camera size={14} /> Add photo</span>}
        </div>
        <input ref={fileRef} type="file" accept="image/*" onChange={handlePhoto} style={{ display: "none" }} />
      </Field>
      <Field label="Description">
        <input value={description} onChange={(e) => setDescription(e.target.value)} style={inputStyle} placeholder="e.g. Decorated pottery sherd" />
      </Field>
      <div style={{ display: "flex", gap: 8 }}>
        <Field label="Depth below surface (cm)">
          <input value={depthCm} onChange={(e) => setDepthCm(e.target.value)} style={inputStyle} placeholder="e.g. 45" />
        </Field>
        <Field label="Elevation (m) — overrides depth if set">
          <input value={elevation} onChange={(e) => setElevation(e.target.value)} style={inputStyle} placeholder={`datum ${datumElevation}`} />
        </Field>
      </div>
      {preview != null && (
        <div style={{ fontFamily: mono, fontSize: 10, color: C.muted, marginTop: -4, marginBottom: 8 }}>→ recorded elevation: {preview} m</div>
      )}
      <Field label="Material type">
        <select value={material} onChange={(e) => setMaterial(e.target.value)} style={inputStyle}>
          {MATERIALS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Field>
      <Field label="Period">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} style={inputStyle}>
          {PERIODS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Stratigraphic unit">
        <select value={layer} onChange={(e) => setLayer(e.target.value)} style={inputStyle}>
          {layers.map((l) => <option key={l.code} value={l.code}>{l.code} — {l.label}</option>)}
        </select>
      </Field>
      <Field label="Storage location (shelf/box)">
        <input value={storageLocation} onChange={(e) => setStorageLocation(e.target.value)} style={inputStyle} placeholder="e.g. Storeroom A - shelf 3" />
      </Field>
      <button onClick={() => onConfirm({ depthCm, elevation, layer, material, period, storageLocation, description, photo })} style={{
        width: "100%", background: C.accent, color: "#12160D", border: "none", borderRadius: 4,
        padding: "8px 0", fontSize: 12, fontWeight: 600, cursor: "pointer", marginTop: 4,
        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
      }}>
        <Plus size={13} /> Log find
      </button>
    </div>
  );
}

function FindDetail({ find, onClose, onDelete }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontFamily: mono, color: C.muted }}>{find.catalogNo || "Find details"}</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <ConfirmDeleteButton size={14} onConfirm={onDelete} />
          <button onClick={onClose} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer" }}><X size={14} /></button>
        </div>
      </div>
      {find.photo && <img src={find.photo} alt="" style={{ width: "100%", height: 100, objectFit: "cover", borderRadius: 4, marginBottom: 8 }} />}
      <div style={{ fontSize: 13, marginBottom: 8 }}>{find.description || "—"}</div>
      <div style={{ fontFamily: mono, fontSize: 11, color: C.muted, lineHeight: 1.8 }}>
        Coordinates: X{find.xM}m / Y{find.yM}m<br />
        {find.elevation != null && <>Elevation: {find.elevation} m<br /></>}
        {find.depthCm && <>Depth: {find.depthCm} cm<br /></>}
        Material: {find.material}<br />
        Period: {find.period || "Unknown"}<br />
        Layer: {find.layer}<br />
        Storage: {find.storageLocation || "—"}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 8, flex: 1 }}>
      <div style={{ fontSize: 10, color: C.muted, marginBottom: 3 }}>{label}</div>
      {children}
    </div>
  );
}

const inputStyle = {
  width: "100%", boxSizing: "border-box", background: C.panel2, border: `1px solid ${C.border}`,
  color: C.text, borderRadius: 4, padding: "6px 8px", fontSize: 12, fontFamily: sans, outline: "none",
};