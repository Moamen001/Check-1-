import { useState, useEffect, useRef, useCallback } from "react";

const TEAL = "#2E9E8F", NAVY = "#1B2D3E";
const uid = () => `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const dayKey = d => new Date(d).toISOString().split("T")[0];
const isToday = d => dayKey(d) === dayKey(new Date());
const timeStr = iso => { try { return new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) } catch { return "–" } };
const dateStr = d => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortDate = d => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const toTimeVal = iso => { try { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` } catch { return "09:00" } };
const applyTime = (base, t) => { const [h, m] = t.split(":").map(Number); const d = new Date(base); d.setHours(h, m, 0, 0); return d.toISOString() };
const durText = (s, e) => { const m = Math.round((new Date(e) - new Date(s)) / 60000); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : m > 0 ? `${m}m` : "" };

// storage — uses localStorage (works in any browser)
const DB = {
  async get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null } catch { return null } },
  async set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }
};

// compress image
const compress = (file, max = 900, q = 0.72) => new Promise(res => {
  const r = new FileReader();
  r.onload = e => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = img.width * sc; c.height = img.height * sc;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL("image/jpeg", q));
    };
    img.src = e.target.result;
  };
  r.readAsDataURL(file);
});

// normalise Google Calendar event
const norm = ev => ({
  id: ev.id || uid(),
  title: ev.summary || ev.title || "Appointment",
  start: (ev.start?.dateTime || ev.start?.date || ev.start || ""),
  end: (ev.end?.dateTime || ev.end?.date || ev.end || ""),
  description: ev.description || ""
});

// GCal API calls
async function gcalFetch(date) {
  const s = new Date(date); s.setHours(0, 0, 0, 0);
  const e = new Date(date); e.setHours(23, 59, 59, 999);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514", max_tokens: 2000,
      system: `Use Google Calendar to list events. Reply ONLY with a raw JSON array: [{"id":"...","title":"...","start":"ISO8601","end":"ISO8601","description":"..."}]. Return [] if none.`,
      messages: [{ role: "user", content: `List all Google Calendar events from ${s.toISOString()} to ${e.toISOString()}` }],
      mcp_servers: [{ type: "url", url: "https://gcal.mcp.claude.com/mcp", name: "gcal" }]
    })
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  if (data.error) throw new Error(data.error.message);
  const blocks = data.content || [];
  for (const b of blocks) {
    if (b.type === "text") {
      const t = b.text.replace(/```[\w]*\n?/g, "").trim();
      try { const p = JSON.parse(t); if (Array.isArray(p)) return p.map(norm) } catch {}
      const m = t.match(/\[[\s\S]*?\]/);
      if (m) try { const p = JSON.parse(m[0]); if (Array.isArray(p)) return p.map(norm) } catch {}
    }
  }
  for (const b of blocks) {
    if (b.type === "mcp_tool_result") {
      const txt = Array.isArray(b.content) ? b.content.map(c => c.text || "").join("") : (b.content?.text || "");
      try { const p = JSON.parse(txt); if (p?.items) return p.items.map(norm); if (Array.isArray(p)) return p.map(norm) } catch {}
    }
  }
  return [];
}

async function gcalDelete(id) {
  try {
    await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 100, system: "Delete the Google Calendar event. Reply ok.", messages: [{ role: "user", content: `Delete event ID: ${id}` }], mcp_servers: [{ type: "url", url: "https://gcal.mcp.claude.com/mcp", name: "gcal" }] })
    });
  } catch {}
}

async function gcalUpdate(ev) {
  try {
    await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 100, system: "Update the Google Calendar event. Reply ok.", messages: [{ role: "user", content: `Update event ID: ${ev.id} — title: "${ev.title}", start: ${ev.start}, end: ${ev.end}` }], mcp_servers: [{ type: "url", url: "https://gcal.mcp.claude.com/mcp", name: "gcal" }] })
    });
  } catch {}
}

const TXLIST = ["Examination", "X-Ray / OPG", "Scaling & Polishing", "Composite Filling", "Amalgam Filling", "Temporary Filling", "Root Canal Treatment", "Crown", "Bridge", "Veneer", "Extraction", "Surgical Extraction", "Implant", "Partial Denture", "Full Denture", "Orthodontic Adjustment", "Whitening", "Fluoride Treatment", "Fissure Sealant", "Emergency Treatment", "Prescription"];

const INP = { width: "100%", padding: "9px 12px", border: "1.5px solid #E2E8F0", borderRadius: "8px", fontSize: "0.84rem", color: NAVY, outline: "none", background: "#FAFBFC" };
const LBL = { display: "block", fontSize: "0.69rem", fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "#64748B", marginBottom: "5px" };
const FO = e => e.target.style.borderColor = TEAL;
const BL = e => e.target.style.borderColor = "#E2E8F0";

// inject styles once
if (!document.getElementById("da-css")) {
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&family=DM+Serif+Display&display=swap"; document.head.appendChild(l);
  const s = document.createElement("style"); s.id = "da-css";
  s.textContent = `*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}body{font-family:'Sora',sans-serif;background:#EEF2F7}input,textarea,select,button{font-family:'Sora',sans-serif}::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#CBD5E1;border-radius:4px}@keyframes spin{to{transform:rotate(360deg)}}@keyframes slR{from{transform:translateX(100%)}to{transform:translateX(0)}}@keyframes slL{from{transform:translateX(-100%)}to{transform:translateX(0)}}@keyframes popIn{from{opacity:0;transform:scale(.93)}to{opacity:1;transform:scale(1)}}@keyframes fadeUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}.slR{animation:slR .27s cubic-bezier(.16,1,.3,1)}.slL{animation:slL .27s cubic-bezier(.16,1,.3,1)}.pop{animation:popIn .18s ease}.fu{animation:fadeUp .16s ease}.card{transition:border-color .15s,box-shadow .15s,transform .15s}.card:hover{border-color:#2E9E8F!important;box-shadow:0 4px 18px rgba(46,158,143,.14)!important;transform:translateY(-1px)}.nb:hover{background:rgba(255,255,255,.08)!important;color:#ddd!important}.mr:hover{background:#F8FAFC}.md:hover{background:#FEF2F2}.chip{transition:all .13s;user-select:none;cursor:pointer}`;
  document.head.appendChild(s);
}

/* ── Confirm ── */
function Confirm({ title, body, onOk, onCancel }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(10,20,35,.55)", zIndex: 600, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div className="pop" style={{ background: "#fff", borderRadius: "18px", padding: "26px 22px", maxWidth: "320px", width: "100%", boxShadow: "0 24px 60px rgba(0,0,0,.22)" }}>
        <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.15rem", color: NAVY, marginBottom: "8px" }}>{title}</div>
        <div style={{ fontSize: "0.84rem", color: "#475569", lineHeight: 1.65, marginBottom: "22px" }}>{body}</div>
        <div style={{ display: "flex", gap: "10px" }}>
          <button onClick={onCancel} style={{ flex: 1, padding: "11px", background: "#F2F5F8", border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer", color: "#475569" }}>Cancel</button>
          <button onClick={onOk} style={{ flex: 1, padding: "11px", background: "#EF4444", border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer", color: "#fff" }}>Delete</button>
        </div>
      </div>
    </div>
  );
}

/* ── Edit Appointment Modal ── */
function EditModal({ event, onSave, onClose }) {
  const [f, setF] = useState({ title: event.title || "", st: toTimeVal(event.start), et: toTimeVal(event.end), desc: event.description || "" });
  const u = (k, v) => setF(p => ({ ...p, [k]: v }));
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(10,20,35,.5)", zIndex: 500, display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="pop" style={{ background: "#fff", borderRadius: "18px", padding: "24px", maxWidth: "370px", width: "100%", boxShadow: "0 24px 60px rgba(0,0,0,.22)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.2rem", color: NAVY }}>Edit Appointment</div>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: "1.3rem", cursor: "pointer", color: "#94A3B8" }}>×</button>
        </div>
        <div style={{ marginBottom: "12px" }}><label style={LBL}>Patient / Title</label><input style={INP} value={f.title} onChange={e => u("title", e.target.value)} onFocus={FO} onBlur={BL} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "11px", marginBottom: "12px" }}>
          <div><label style={LBL}>Start</label><input style={INP} type="time" value={f.st} onChange={e => u("st", e.target.value)} onFocus={FO} onBlur={BL} /></div>
          <div><label style={LBL}>End</label><input style={INP} type="time" value={f.et} onChange={e => u("et", e.target.value)} onFocus={FO} onBlur={BL} /></div>
        </div>
        <div style={{ marginBottom: "20px" }}><label style={LBL}>Notes</label><textarea style={{ ...INP, minHeight: "65px", resize: "vertical" }} value={f.desc} onChange={e => u("desc", e.target.value)} onFocus={FO} onBlur={BL} /></div>
        <div style={{ display: "flex", gap: "10px" }}>
          <button onClick={onClose} style={{ flex: 1, padding: "11px", background: "#F2F5F8", border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer", color: "#475569" }}>Cancel</button>
          <button onClick={() => onSave({ ...event, title: f.title, start: applyTime(event.start, f.st), end: applyTime(event.start, f.et), description: f.desc })} style={{ flex: 1, padding: "11px", background: TEAL, border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer", color: "#fff" }}>Save</button>
        </div>
      </div>
    </div>
  );
}

/* ── Photo Uploader ── */
function Photos({ photos, onChange }) {
  const ref = useRef();
  const add = async e => {
    const files = Array.from(e.target.files);
    const data = await Promise.all(files.map(compress));
    onChange([...photos, ...data.map((d, i) => ({ id: uid(), data: d, name: files[i].name }))]);
  };
  return (
    <div>
      <div onClick={() => ref.current?.click()} style={{ border: "2px dashed #CBD5E1", borderRadius: "12px", padding: "15px", textAlign: "center", cursor: "pointer", color: "#94A3B8", fontSize: "0.83rem", background: "#FAFBFC", transition: "all .15s" }} onMouseEnter={e => { e.currentTarget.style.borderColor = TEAL; e.currentTarget.style.background = "#F0FDF9" }} onMouseLeave={e => { e.currentTarget.style.borderColor = "#CBD5E1"; e.currentTarget.style.background = "#FAFBFC" }}>
        <div style={{ fontSize: "1.4rem", marginBottom: "3px" }}>📷</div>
        <div style={{ fontWeight: 500 }}>Upload Clinical Photos</div>
        <div style={{ fontSize: "0.71rem", marginTop: "2px" }}>X-rays · intraoral · periapical</div>
      </div>
      <input ref={ref} type="file" accept="image/*" multiple style={{ display: "none" }} onChange={add} />
      {photos.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "7px", marginTop: "10px" }}>
          {photos.map(p => (
            <div key={p.id} style={{ position: "relative", aspectRatio: "1", borderRadius: "8px", overflow: "hidden", background: "#F2F5F8" }}>
              <img src={p.data} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <button onClick={() => onChange(photos.filter(x => x.id !== p.id))} style={{ position: "absolute", top: "3px", right: "3px", width: "18px", height: "18px", background: "rgba(0,0,0,.65)", color: "#fff", border: "none", borderRadius: "50%", cursor: "pointer", fontSize: "0.68rem", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Record Panel ── */
function RecordPanel({ event, record, onSave, onClose }) {
  const [f, setF] = useState(record || {
    patientName: event?.title?.replace(/dr.?|appointment|appt/gi, "").trim() || "",
    age: "", gender: "", phone: "", complaint: "", diagnosis: "", treatments: [], notes: "", photos: []
  });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const u = (k, v) => setF(p => ({ ...p, [k]: v }));
  const tog = t => setF(p => ({ ...p, treatments: p.treatments.includes(t) ? p.treatments.filter(x => x !== t) : [...p.treatments, t] }));
  const ST = { fontSize: "0.66rem", fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: TEAL, marginBottom: "10px", paddingBottom: "5px", borderBottom: "1px solid #E2E8F0" };
  const save = async () => { setSaving(true); await onSave({ ...f, savedAt: new Date().toISOString() }); setSaving(false); setDone(true); setTimeout(() => setDone(false), 2000) };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(10,20,35,.45)", zIndex: 400, display: "flex", justifyContent: "flex-end" }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="slR" style={{ width: "440px", maxWidth: "100vw", background: "#fff", height: "100vh", display: "flex", flexDirection: "column", boxShadow: "-14px 0 48px rgba(0,0,0,.18)" }}>
        <div style={{ background: NAVY, padding: "18px 22px", flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.15rem", color: "#fff" }}>{record ? "Edit Visit Record" : "New Visit Record"}</div>
            <div style={{ fontSize: "0.71rem", color: "#64A7A0", marginTop: "3px" }}>{event?.start ? `${timeStr(event.start)} – ${timeStr(event.end)}  ·  ${shortDate(event.start)}` : "Manual entry"}</div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#64A7A0", fontSize: "1.4rem", cursor: "pointer" }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 22px" }}>
          <div style={{ marginBottom: "18px" }}>
            <div style={ST}>🧑 Patient Information</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
              <div style={{ gridColumn: "1/-1" }}><label style={LBL}>Full Name</label><input style={INP} value={f.patientName} onChange={e => u("patientName", e.target.value)} placeholder="Patient full name" onFocus={FO} onBlur={BL} /></div>
              <div><label style={LBL}>Age</label><input style={INP} type="number" value={f.age} onChange={e => u("age", e.target.value)} placeholder="Years" onFocus={FO} onBlur={BL} /></div>
              <div><label style={LBL}>Gender</label>
                <select style={INP} value={f.gender} onChange={e => u("gender", e.target.value)}>
                  <option value="">—</option><option>Male</option><option>Female</option><option>Other</option>
                </select>
              </div>
              <div style={{ gridColumn: "1/-1" }}><label style={LBL}>Phone</label><input style={INP} value={f.phone} onChange={e => u("phone", e.target.value)} placeholder="+1 000 000 0000" onFocus={FO} onBlur={BL} /></div>
            </div>
          </div>
          <div style={{ marginBottom: "18px" }}>
            <div style={ST}>🦷 Clinical Details</div>
            <div style={{ marginBottom: "10px" }}><label style={LBL}>Chief Complaint</label><input style={INP} value={f.complaint} onChange={e => u("complaint", e.target.value)} placeholder="e.g. Pain upper right molar" onFocus={FO} onBlur={BL} /></div>
            <div><label style={LBL}>Diagnosis</label><textarea style={{ ...INP, minHeight: "74px", resize: "vertical" }} value={f.diagnosis} onChange={e => u("diagnosis", e.target.value)} placeholder="Clinical diagnosis, tooth numbering…" onFocus={FO} onBlur={BL} /></div>
          </div>
          <div style={{ marginBottom: "18px" }}>
            <div style={ST}>⚙️ Treatment Done</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" }}>
              {TXLIST.map(t => {
                const on = f.treatments.includes(t);
                return <div key={t} className="chip" onClick={() => tog(t)} style={{ padding: "5px 10px", borderRadius: "20px", fontSize: "0.76rem", fontWeight: 500, background: on ? NAVY : "#F2F5F8", color: on ? "#fff" : "#475569", border: `1.5px solid ${on ? NAVY : "#E2E8F0"}` }}>{t}</div>;
              })}
            </div>
            <label style={LBL}>Notes</label>
            <textarea style={{ ...INP, minHeight: "80px", resize: "vertical" }} value={f.notes} onChange={e => u("notes", e.target.value)} placeholder="Materials, tooth numbers, follow-up, medications…" onFocus={FO} onBlur={BL} />
          </div>
          <div><div style={ST}>📷 Clinical Photos</div><Photos photos={f.photos} onChange={v => u("photos", v)} /></div>
        </div>
        <div style={{ padding: "14px 22px", borderTop: "1px solid #E2E8F0", display: "flex", gap: "10px", flexShrink: 0, background: "#FAFBFC" }}>
          <button onClick={onClose} style={{ padding: "11px 18px", background: "#F2F5F8", color: "#475569", border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer" }}>Cancel</button>
          <button onClick={save} disabled={saving} style={{ flex: 1, padding: "11px", border: "none", borderRadius: "10px", fontSize: "0.84rem", fontWeight: 600, cursor: saving ? "not-allowed" : "pointer", background: done ? "#22C55E" : TEAL, color: "#fff", transition: "background .3s" }}>
            {saving ? "Saving…" : done ? "✓ Saved!" : "Save Record"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Appointment Card ── */
function ApptCard({ event, record, onRecord, onEdit, onDelete }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef();
  const has = !!record;
  const initials = has && record.patientName ? record.patientName.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase() : null;
  useEffect(() => {
    if (!menu) return;
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setMenu(false) };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);
  return (
    <div className="card fu" style={{ background: "#fff", borderRadius: "14px", padding: "13px 14px", marginBottom: "9px", border: "1.5px solid #E8EDF2", display: "flex", alignItems: "center", gap: "12px" }}>
      <div onClick={onRecord} style={{ width: "54px", textAlign: "center", flexShrink: 0, cursor: "pointer" }}>
        <div style={{ fontSize: "0.85rem", fontWeight: 700, color: NAVY }}>{timeStr(event.start)}</div>
        <div style={{ fontSize: "0.67rem", color: "#94A3B8", marginTop: "1px" }}>{durText(event.start, event.end)}</div>
      </div>
      <div onClick={onRecord} style={{ width: "4px", height: "40px", borderRadius: "2px", background: has ? TEAL : "#E2E8F0", flexShrink: 0, cursor: "pointer" }} />
      <div onClick={onRecord} style={{ width: "37px", height: "37px", borderRadius: "50%", background: initials ? NAVY : "#F0F4F8", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.8rem", flexShrink: 0, cursor: "pointer" }}>{initials || "🦷"}</div>
      <div onClick={onRecord} style={{ flex: 1, minWidth: 0, cursor: "pointer" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
          <div style={{ fontWeight: 600, fontSize: "0.89rem", color: NAVY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{has && record.patientName ? record.patientName : event.title || "Appointment"}</div>
          {event.isManual && <span style={{ fontSize: "0.6rem", background: "#EFF6FF", color: "#3B82F6", padding: "2px 5px", borderRadius: "5px", fontWeight: 600, flexShrink: 0 }}>Manual</span>}
        </div>
        <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {has ? [record.age && `${record.age}y`, record.gender, record.treatments?.slice(0, 2).join(" · ")].filter(Boolean).join("  ·  ") || "Record added" : event.description || "Tap to add patient record"}
        </div>
        {has && record.treatments?.length > 0 && (
          <div style={{ display: "flex", gap: "4px", marginTop: "5px", flexWrap: "wrap" }}>
            {record.treatments.slice(0, 3).map(t => <span key={t} style={{ fontSize: "0.62rem", background: "#F0FDF9", color: "#15803D", padding: "2px 7px", borderRadius: "7px", fontWeight: 600 }}>{t}</span>)}
            {record.treatments.length > 3 && <span style={{ fontSize: "0.62rem", color: "#94A3B8" }}>+{record.treatments.length - 3}</span>}
          </div>
        )}
      </div>
      {has && record.photos?.length > 0 && <img src={record.photos[0].data} style={{ width: "35px", height: "35px", borderRadius: "7px", objectFit: "cover", flexShrink: 0, cursor: "pointer" }} onClick={onRecord} alt="" />}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "5px", flexShrink: 0, position: "relative" }} ref={ref}>
        <span onClick={onRecord} style={{ fontSize: "0.64rem", padding: "3px 8px", borderRadius: "20px", fontWeight: 600, background: has ? "#F0FDF9" : "#F8FAFC", color: has ? "#15803D" : "#94A3B8", border: `1px solid ${has ? "#BBFCD3" : "#E2E8F0"}`, cursor: "pointer", whiteSpace: "nowrap" }}>{has ? "✓ Recorded" : "+ Record"}</span>
        <button onClick={e => { e.stopPropagation(); setMenu(o => !o) }} style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", fontSize: "1.15rem", padding: "1px 5px", borderRadius: "5px", lineHeight: 1 }}>⋯</button>
        {menu && (
          <div style={{ position: "absolute", top: "100%", right: 0, background: "#fff", border: "1.5px solid #E2E8F0", borderRadius: "12px", boxShadow: "0 8px 28px rgba(0,0,0,.13)", zIndex: 60, minWidth: "170px", overflow: "hidden" }}>
            <div className="mr" onClick={() => { setMenu(false); onRecord() }} style={{ padding: "11px 14px", fontSize: "0.83rem", cursor: "pointer", color: NAVY, borderBottom: "1px solid #F0F4F8", fontWeight: 500 }}>📋  Add / Edit Record</div>
            <div className="mr" onClick={() => { setMenu(false); onEdit() }} style={{ padding: "11px 14px", fontSize: "0.83rem", cursor: "pointer", color: NAVY, borderBottom: "1px solid #F0F4F8", fontWeight: 500 }}>✏️  Edit Appointment</div>
            <div className="md" onClick={() => { setMenu(false); onDelete() }} style={{ padding: "11px 14px", fontSize: "0.83rem", cursor: "pointer", color: "#EF4444", fontWeight: 500 }}>🗑️  Delete</div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── All Patients ── */
function AllPatients({ patients }) {
  const [q, setQ] = useState("");
  const list = Object.entries(patients)
    .map(([id, r]) => ({ id, ...r }))
    .filter(r => !q || r.patientName?.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0));
  return (
    <div style={{ padding: "16px 14px", maxWidth: "780px", margin: "0 auto" }}>
      <div style={{ marginBottom: "16px" }}>
        <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.65rem", color: NAVY }}>Patient Records</div>
        <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: "3px" }}>{Object.keys(patients).length} records stored</div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍  Search patients…" style={{ marginTop: "12px", width: "100%", padding: "10px 14px", border: "1.5px solid #E2E8F0", borderRadius: "11px", fontSize: "0.86rem", outline: "none", background: "#fff" }} onFocus={FO} onBlur={BL} />
      </div>
      {list.length === 0 ? (
        <div style={{ textAlign: "center", padding: "70px 20px", color: "#94A3B8" }}>
          <div style={{ fontSize: "3rem", marginBottom: "10px" }}>🦷</div>
          <div style={{ fontSize: "0.97rem", fontWeight: 500, color: "#64748B" }}>{q ? "No patients match" : "No records yet"}</div>
          <div style={{ fontSize: "0.81rem", marginTop: "4px" }}>Fill records from the agenda to see them here</div>
        </div>
      ) : list.map(r => (
        <div key={r.id} className="card fu" style={{ background: "#fff", border: "1.5px solid #E8EDF2", borderRadius: "14px", padding: "13px 15px", marginBottom: "9px", display: "flex", alignItems: "center", gap: "12px" }}>
          <div style={{ width: "41px", height: "41px", borderRadius: "50%", background: NAVY, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.93rem", flexShrink: 0 }}>{(r.patientName || "?")[0].toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: "0.89rem", color: NAVY }}>{r.patientName || "Unknown"}{r.age ? `  ·  ${r.age}y` : ""}{r.gender ? `  ·  ${r.gender}` : ""}</div>
            <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.diagnosis || r.complaint || "No diagnosis"}{r.savedAt ? `  ·  ${new Date(r.savedAt).toLocaleDateString()}` : ""}</div>
            {r.treatments?.length > 0 && (
              <div style={{ display: "flex", gap: "4px", marginTop: "5px", flexWrap: "wrap" }}>
                {r.treatments.slice(0, 4).map(t => <span key={t} style={{ fontSize: "0.62rem", background: "#F0F9FF", color: "#0369A1", padding: "2px 6px", borderRadius: "6px", fontWeight: 600 }}>{t}</span>)}
                {r.treatments.length > 4 && <span style={{ fontSize: "0.62rem", color: "#94A3B8" }}>+{r.treatments.length - 4}</span>}
              </div>
            )}
          </div>
          {r.photos?.length > 0 && (
            <div style={{ display: "flex", gap: "5px", flexShrink: 0 }}>
              {r.photos.slice(0, 2).map(p => <img key={p.id} src={p.data} style={{ width: "41px", height: "41px", borderRadius: "7px", objectFit: "cover" }} alt="" />)}
              {r.photos.length > 2 && <div style={{ width: "41px", height: "41px", borderRadius: "7px", background: "#F2F5F8", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.72rem", color: "#64748B", fontWeight: 600 }}>+{r.photos.length - 2}</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── Sidebar ── */
function Sidebar({ date, onDate, total, recorded, loading, view, onView, onAdd, onClose }) {
  const today = isToday(date);
  const shift = n => { const d = new Date(date); d.setDate(d.getDate() + n); onDate(d) };
  return (
    <aside className="slL" style={{ position: "fixed", left: 0, top: 0, bottom: 0, zIndex: 200, width: "252px", background: NAVY, display: "flex", flexDirection: "column", overflowY: "auto" }}>
      <button onClick={onClose} style={{ position: "absolute", top: "12px", right: "12px", background: "rgba(255,255,255,.08)", border: "none", color: "#94A3B8", width: "29px", height: "29px", borderRadius: "7px", cursor: "pointer", fontSize: "1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
      <div style={{ padding: "22px 20px 16px", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
        <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.3rem", color: "#fff" }}>🦷 DentaLog</div>
        <div style={{ fontSize: "0.62rem", color: "#64A7A0", letterSpacing: ".14em", textTransform: "uppercase", marginTop: "2px" }}>Dental Practice Agenda</div>
      </div>
      <div style={{ padding: "14px 14px 7px" }}>
        <div style={{ background: "rgba(255,255,255,.05)", borderRadius: "13px", padding: "13px", textAlign: "center" }}>
          <div style={{ fontSize: "0.65rem", color: "#64A7A0", textTransform: "uppercase", letterSpacing: ".1em", marginBottom: "2px" }}>{date.toLocaleDateString("en-US", { weekday: "long" })}</div>
          <div style={{ fontSize: "2.6rem", fontWeight: 700, color: "#fff", lineHeight: 1 }}>{date.getDate()}</div>
          <div style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: "2px" }}>{date.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
        </div>
        <div style={{ display: "flex", gap: "7px", marginTop: "8px" }}>
          <button onClick={() => shift(-1)} style={{ flex: 1, padding: "7px", background: "rgba(255,255,255,.07)", border: "none", color: "#CBD5E1", borderRadius: "8px", cursor: "pointer", fontSize: "0.76rem" }}>← Prev</button>
          <button onClick={() => shift(1)} style={{ flex: 1, padding: "7px", background: "rgba(255,255,255,.07)", border: "none", color: "#CBD5E1", borderRadius: "8px", cursor: "pointer", fontSize: "0.76rem" }}>Next →</button>
        </div>
        {!today && <button onClick={() => onDate(new Date())} style={{ width: "100%", marginTop: "7px", padding: "7px", background: TEAL, border: "none", color: "#fff", borderRadius: "8px", cursor: "pointer", fontSize: "0.76rem", fontWeight: 600 }}>Go to Today</button>}
      </div>
      {!loading && (
        <div style={{ margin: "6px 13px", padding: "11px 13px", background: "rgba(255,255,255,.05)", borderRadius: "11px" }}>
          {[["Appointments", total, "#fff"], ["Recorded", recorded, "#3BBFAE"], ["Pending", total - recorded, "#E5845C"]].map(([k, v, c]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px", fontSize: "0.76rem" }}>
              <span style={{ color: "#64A7A0" }}>{k}</span><span style={{ fontWeight: 700, color: c }}>{v}</span>
            </div>
          ))}
        </div>
      )}
      <nav style={{ padding: "5px 11px", flex: 1 }}>
        {[["agenda", "📅 Agenda"], ["patients", "👥 All Patients"]].map(([id, label]) => (
          <div key={id} className="nb" onClick={() => { onView(id); onClose() }} style={{ padding: "10px 11px", borderRadius: "10px", cursor: "pointer", marginBottom: "3px", fontSize: "0.83rem", fontWeight: 500, background: view === id ? "rgba(46,158,143,.22)" : "transparent", color: view === id ? "#3BBFAE" : "#94A3B8", transition: "all .15s" }}>{label}</div>
        ))}
      </nav>
      <button onClick={() => { onAdd(); onClose() }} style={{ margin: "0 13px 18px", padding: "11px", background: TEAL, border: "none", color: "#fff", borderRadius: "10px", cursor: "pointer", fontSize: "0.83rem", fontWeight: 600 }}>+ Manual Appointment</button>
    </aside>
  );
}

/* ── App ── */
export default function App() {
  const [view, setView] = useState("agenda");
  const [date, setDate] = useState(new Date());
  const [gcal, setGcal] = useState([]);
  const [manual, setManual] = useState([]);
  const [loading, setLoading] = useState(false);
  const [calErr, setCalErr] = useState(null);
  const [patients, setPatients] = useState({});
  const [sidebar, setSidebar] = useState(false);
  const [recEv, setRecEv] = useState(null);
  const [editEv, setEditEv] = useState(null);
  const [delEv, setDelEv] = useState(null);

  useEffect(() => { DB.get("da:patients").then(d => d && setPatients(d)); DB.get("da:manual").then(d => d && setManual(d)); }, []);

  const loadCal = useCallback(async d => {
    setLoading(true); setCalErr(null);
    try { setGcal(await gcalFetch(d)) }
    catch (e) { setCalErr(e.message || "Calendar sync failed"); setGcal([]) }
    finally { setLoading(false) }
  }, []);

  useEffect(() => { loadCal(date) }, [date, loadCal]);

  const dk = dayKey(date);
  const todayM = manual.filter(e => dayKey(e.start) === dk);
  const events = [...gcal, ...todayM].sort((a, b) => new Date(a.start) - new Date(b.start));
  const recorded = events.filter(e => patients[e.id]).length;

  const saveP = async up => { setPatients(up); await DB.set("da:patients", up) };
  const saveM = async up => { setManual(up); await DB.set("da:manual", up) };

  const addManual = () => {
    const s = new Date(date); s.setHours(9, 0, 0, 0);
    const e = new Date(s); e.setMinutes(30);
    const ev = { id: uid(), title: "New Appointment", start: s.toISOString(), end: e.toISOString(), description: "", isManual: true };
    saveM([...manual, ev]); setEditEv(ev);
  };

  const onEditSave = async u => {
    if (u.isManual) await saveM(manual.map(e => e.id === u.id ? u : e));
    else { gcalUpdate(u); setGcal(g => g.map(e => e.id === u.id ? u : e)); }
    setEditEv(null);
  };

  const onDelete = async ev => {
    if (ev.isManual) await saveM(manual.filter(e => e.id !== ev.id));
    else { gcalDelete(ev.id); setGcal(g => g.filter(e => e.id !== ev.id)); }
    const { [ev.id]: _, ...rest } = patients; await saveP(rest); setDelEv(null);
  };

  const onRecSave = async rec => { await saveP({ ...patients, [recEv.id]: rec }); setRecEv(null) };
  const today = isToday(date);

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "#EEF2F7", fontFamily: "'Sora',sans-serif" }}>
      {sidebar && <div onClick={() => setSidebar(false)} style={{ position: "fixed", inset: 0, background: "rgba(10,20,35,.5)", zIndex: 190 }} />}
      {sidebar && <Sidebar date={date} onDate={d => { setDate(d); setSidebar(false) }} total={events.length} recorded={recorded} loading={loading} view={view} onView={setView} onAdd={addManual} onClose={() => setSidebar(false)} />}

      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", width: "100%" }}>
        {/* topbar */}
        <div style={{ background: "#EEF2F7", padding: "12px 15px 10px", display: "flex", alignItems: "center", gap: "12px", borderBottom: "1px solid #E2E8F0", flexShrink: 0 }}>
          <button onClick={() => setSidebar(true)} style={{ width: "37px", height: "37px", background: NAVY, border: "none", borderRadius: "10px", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px", flexShrink: 0 }}>
            {[0, 1, 2].map(i => <div key={i} style={{ width: "15px", height: "2px", background: "#fff", borderRadius: "2px" }} />)}
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: "1.05rem", color: NAVY, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{view === "agenda" ? (today ? "Today's Schedule" : dateStr(date)) : "Patient Records"}</div>
            {view === "agenda" && <div style={{ fontSize: "0.69rem", color: "#64748B" }}>{loading ? "Loading…" : `${events.length} appt${events.length !== 1 ? "s" : ""}${recorded ? `  ·  ${recorded} recorded` : ""}`}</div>}
          </div>
          {view === "agenda" && <button onClick={() => loadCal(date)} style={{ padding: "7px 12px", background: "#fff", border: "1.5px solid #E2E8F0", borderRadius: "8px", cursor: "pointer", fontSize: "0.75rem", color: "#475569", fontWeight: 500, flexShrink: 0 }}>↻ Sync</button>}
        </div>

        {/* content */}
        <div style={{ flex: 1, overflowY: "auto" }}>
          {view === "agenda" ? (
            <div style={{ padding: "15px 13px", maxWidth: "760px", margin: "0 auto" }}>
              {calErr && (
                <div style={{ background: "#FFF7ED", border: "1px solid #FED7AA", borderRadius: "12px", padding: "13px 15px", marginBottom: "14px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "5px" }}><span>⚠️</span><span style={{ fontSize: "0.83rem", fontWeight: 600, color: "#92400E" }}>Could not load Google Calendar</span></div>
                  <div style={{ fontSize: "0.78rem", color: "#78350F", lineHeight: 1.6, marginBottom: "6px" }}>Go to <strong>claude.ai → Settings → Integrations</strong> and make sure Google Calendar is enabled, then tap <strong>↻ Sync</strong>.</div>
                  <div style={{ fontSize: "0.74rem", color: "#A16207" }}>You can still add manual appointments below.</div>
                </div>
              )}
              {loading ? (
                <div style={{ textAlign: "center", padding: "70px 20px", color: "#94A3B8" }}>
                  <div style={{ fontSize: "2.2rem", marginBottom: "10px", display: "inline-block", animation: "spin 1s linear infinite" }}>⟳</div>
                  <div style={{ fontSize: "0.9rem" }}>Syncing with Google Calendar…</div>
                </div>
              ) : events.length === 0 ? (
                <div style={{ textAlign: "center", padding: "70px 20px", color: "#94A3B8" }}>
                  <div style={{ fontSize: "3rem", marginBottom: "10px" }}>📅</div>
                  <div style={{ fontSize: "0.97rem", fontWeight: 500, color: "#64748B" }}>No appointments for this day</div>
                  <div style={{ fontSize: "0.81rem", marginTop: "4px" }}>Open the menu → <strong>+ Manual Appointment</strong></div>
                </div>
              ) : events.map(ev => (
                <ApptCard key={ev.id} event={ev} record={patients[ev.id]} onRecord={() => setRecEv(ev)} onEdit={() => setEditEv(ev)} onDelete={() => setDelEv(ev)} />
              ))}
            </div>
          ) : <AllPatients patients={patients} />}
        </div>
      </div>

      {recEv && <RecordPanel event={recEv} record={patients[recEv.id]} onSave={onRecSave} onClose={() => setRecEv(null)} />}
      {editEv && <EditModal event={editEv} onSave={onEditSave} onClose={() => setEditEv(null)} />}
      {delEv && <Confirm title="Delete Appointment?" body={`This will permanently remove "${delEv.title || "this appointment"}" and its patient record.`} onOk={() => onDelete(delEv)} onCancel={() => setDelEv(null)} />}
    </div>
  );
}
