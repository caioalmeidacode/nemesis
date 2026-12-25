"use strict";

const qs = new URLSearchParams(location.search);
const TOKEN = qs.get("t") || sessionStorage.getItem("nemesis_t") || "";
sessionStorage.setItem("nemesis_t", TOKEN);
if (qs.has("t")) history.replaceState(null, "", "/");

async function api(method, path, body) {
  const opt = { method, headers: { "X-Nemesis": TOKEN } };
  if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers["Content-Type"] = "application/json"; }
  const r = await fetch(path, opt);
  let data = null;
  try { data = await r.json(); } catch { }
  if (!r.ok) throw new Error((data && data.error) || `Error ${r.status}`);
  return data;
}

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  st: null,
  setup: false,
  selected: "",
  drag: null,
  pending: {},
  fit: null,
  showKey: false,
  draftKey: null,
  lastSig: "",
  message: null,
  hint: null,
  forgetArmed: "",
};

const SWITCHES = [
  ["Mouse", [
    ["paused", "Cross screens", "The mouse crosses to the machine whose screen touches this one. Off: it stays here. Ctrl+Alt+P", true],
    ["switchWhileDragging", "While dragging", "Crosses even with a mouse button held. Off: dragging a window to the edge stays here."],
    ["hideCursor", "Hide when away", "This machine hides its cursor while the mouse is on another one."],
  ]],
  ["Keyboard", [
    ["hotkeys", "Shortcuts", "Ctrl+Alt with F1 to F4 jumps to a port, L locks every machine, P pauses, R reconnects."],
  ]],
  ["Clipboard", [
    ["clipboard", "Text, images", "What is copied on one machine can be pasted on the others."],
    ["files", "Files", "Copy in Explorer, take the mouse to the other machine and paste."],
  ]],
  ["Sound", [
    ["pullAudio", "All of it here", "Plays the sound of every machine on this one and mutes the others. Turn on only where you sit."],
  ]],
  ["Power", [
    ["keepAwake", "Keep awake", "While you use this machine the others do not sleep or start the screen saver."],
  ]],
];

let messageTimer = 0;
function toast(text, kind = "info", ms = 4200) {
  if ($("#onboard") || !$("#display")) {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.textContent = text;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), ms);
    return;
  }
  S.message = { text, kind };
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { S.message = null; renderDisplay(); }, ms);
  renderDisplay();
}

async function act(fn) {
  try {
    const r = await fn();
    if (r && r.self) { S.st = r; render(true); }
    return r;
  } catch (e) { toast(e.message, "error"); return null; }
}

function fmtAgo(ts) {
  if (!ts) return "never";
  const s = Date.now() / 1000 - ts;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const fmtRTT = v => v < 1 ? "< 1 ms" : `${v.toFixed(v < 10 ? 1 : 0)} ms`;

function machines() {
  const st = S.st;
  const list = [{ id: st.self.id, name: st.self.name, monitors: st.self.monitors, online: true, self: true }];
  for (const p of st.peers) if (p.monitors && p.monitors.length) list.push({ ...p, self: false });
  return list;
}

const activeId = () => S.st.control.active;

function ports() {
  const all = machines(), order = S.st.control.order || [];
  const rank = m => { const i = order.indexOf(m.id); return i < 0 ? 99 : i; };
  return all.sort((a, b) => rank(a) - rank(b));
}

function portOf(id) { return ports().findIndex(m => m.id === id) + 1; }

function render(force) {
  if (!S.st) return;
  if (!S.st.onboarded) { showOnboarding(); return; }
  hideOnboarding();
  if (S.drag) return;
  const sig = signature();
  if (force || sig !== S.lastSig) {
    S.lastSig = sig;
    renderDesk();
    renderNotices();
    renderPorts();
    renderSwitches();
    const typing = document.activeElement?.matches("#setup input");
    if (S.setup && (force || !typing)) renderSetup();
  }
  renderDisplay();
  const on = S.st.peers.filter(p => p.online).length + 1;
  $("#hints > span").textContent = `${on} ${on === 1 ? "machine" : "machines"} connected`;
}

function signature() {
  const st = S.st;
  const peers = st.peers.map(p => [p.id, p.name, p.online, p.addr, p.monitors]);
  return JSON.stringify([st.self, st.key, st.options, st.manual, peers, st.sightings.map(s => [s.addr, s.name, s.wrongKey]), st.failures, st.layout, st.control, st.admin, st.autostartActive, st.secureInput, st.exe]);
}

function renderPorts() {
  const here = activeId(), list = ports(), order = S.st.control.order || [];
  if (!list.some(m => m.id === S.selected)) S.selected = S.st.self.id;
  $("#ports").innerHTML = Array.from({ length: Math.max(4, list.length) }, (_, i) => {
    const m = list[i];
    if (!m) return `<div class="port vacant"><b>${i + 1}</b><span class="led"></span><span class="pn">empty</span></div>`;
    const cls = [m.online && "on", m.id === here && "here", m.id === S.selected && "selected"].filter(Boolean).join(" ");
    return `<button class="port ${cls}" data-port="${m.id}" title="${order.indexOf(m.id) >= 0 && i < 4 ? `Ctrl+Alt+F${i + 1} jumps to it` : ""}"><b>${i + 1}</b><span class="led"></span><span class="pn">${esc(m.name)}</span></button>`;
  }).join("");
}

function renderSwitches() {
  const o = S.st.options;
  $("#switches").innerHTML = SWITCHES.map(([group, list]) => `<fieldset><legend>${group}</legend><div>${list.map(([key, label, , inverted]) => rocker(key, label, inverted ? !o[key] : o[key])).join("")}</div></fieldset>`).join("");
}

function rocker(key, label, on) {
  return `<button class="rocker ${on ? "on" : ""}" data-opt="${key}" role="switch" aria-checked="${on}"><span>${label}</span><i class="switch"></i></button>`;
}

function renderDisplay() {
  const el = $("#display");
  if (!el || !S.st) return;
  const m = machines().find(x => x.id === S.selected) || machines()[0];
  let html, kind = "";
  if (S.message) {
    kind = S.message.kind;
    html = `<p>${esc(S.message.text)}</p>`;
  } else if (S.hint) {
    html = `<h2>${esc(S.hint[0])}</h2><p>${esc(S.hint[1])}</p>`;
  } else {
    const screens = m.monitors.map(r => `${r.w}×${r.h}`).join(" + ");
    const where = m.id === activeId() ? "Mouse is here" : m.online ? "Connected" : `Off, seen ${fmtAgo(m.lastSeen)}`;
    const link = m.self ? S.st.self.ips.join("  ") : `${m.addr || ""}${m.online ? "  " + fmtRTT(m.rtt) : ""}`;
    html = `<h2><b>${portOf(m.id)}</b> ${esc(m.name)}</h2><p>${m.self ? "This machine. " : ""}${S.st.options.paused ? "Crossing is off" : where}</p><p class="data">${esc(link)}</p><p class="data">${esc(screens)}</p>`;
  }
  if (el.innerHTML !== html) el.innerHTML = html;
  el.className = kind;
  const forget = $("#forget");
  forget.disabled = m.self;
  forget.textContent = S.forgetArmed === m.id ? "Confirm" : "Forget";
}

function renderNotices() {
  const st = S.st, model = layoutModel(), out = [];
  for (const m of isolated(model)) out.push(`<b>${esc(m.name)}</b> touches no other screen, so the mouse cannot reach it. Drag it until the edges meet.`);
  if (model.length === 1) out.push("No other machine yet. Open Nemesis on the other one and type the same key; it shows up here.");
  for (const s of st.sightings.filter(x => x.wrongKey)) out.push(`<b>${esc(s.name || s.addr)}</b> (${esc(s.addr)}) has a different key. Both must use the same one.`);
  for (const [addr, why] of Object.entries(st.failures || {})) out.push(`${esc(addr)}: ${esc(why)}.`);
  if (!st.admin) out.push("Nemesis is not running as administrator, so Windows blocks it inside elevated windows.");
  $("#notices").innerHTML = out.map(t => `<li>${t}</li>`).join("");
}

function layoutModel() {
  const pos = S.st.layout.positions || {};
  return machines().map(m => {
    const p = S.drag && S.drag.id === m.id ? S.drag.pos : S.pending[m.id] || pos[m.id] || { x: 0, y: 0 };
    return { ...m, pos: p, rects: m.monitors.map(mo => ({ x: mo.x + p.x, y: mo.y + p.y, w: mo.w, h: mo.h, primary: mo.primary })) };
  });
}

function bbox(rects) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function computeFit(model, W, H) {
  const all = model.flatMap(m => m.rects);
  const b = bbox(all);
  const scale = Math.min((W - 160) / Math.max(b.w, 1), (H - 130) / Math.max(b.h, 1), 0.2);
  return { scale, ox: (W - b.w * scale) / 2 - b.x * scale, oy: (H - b.h * scale) / 2 - b.y * scale };
}

function overlapLen(a0, al, b0, bl) { return Math.min(a0 + al, b0 + bl) - Math.max(a0, b0); }

function touches(a, b) {
  const vert = (a.x + a.w === b.x || b.x + b.w === a.x) && overlapLen(a.y, a.h, b.y, b.h) > 0;
  const hor = (a.y + a.h === b.y || b.y + b.h === a.y) && overlapLen(a.x, a.w, b.x, b.w) > 0;
  return vert || hor;
}

function isolated(model) {
  if (model.length < 2) return [];
  return model.filter(m => !model.some(o => o.id !== m.id && m.rects.some(r => o.rects.some(q => touches(r, q)))));
}

function crossings(model) {
  const out = [];
  model.forEach((m, i) => model.slice(i + 1).forEach(o => {
    if (!m.online || !o.online) return;
    for (const a of m.rects) for (const b of o.rects) {
      const h = overlapLen(a.y, a.h, b.y, b.h), w = overlapLen(a.x, a.w, b.x, b.w);
      if (h > 0 && a.x + a.w === b.x) out.push({ x: b.x, y: Math.max(a.y, b.y), len: h, vertical: true });
      if (h > 0 && b.x + b.w === a.x) out.push({ x: a.x, y: Math.max(a.y, b.y), len: h, vertical: true });
      if (w > 0 && a.y + a.h === b.y) out.push({ x: Math.max(a.x, b.x), y: b.y, len: w });
      if (w > 0 && b.y + b.h === a.y) out.push({ x: Math.max(a.x, b.x), y: a.y, len: w });
    }
  }));
  return out;
}

function drawCrossings(model) {
  const f = S.fit, off = S.st.options.paused;
  $("#crossings").innerHTML = crossings(model).map(c => `<i class="${c.vertical ? "v" : "h"} ${off ? "off" : ""}" style="left:${c.x * f.scale + f.ox}px;top:${c.y * f.scale + f.oy}px;${c.vertical ? "height" : "width"}:${c.len * f.scale}px"></i>`).join("");
}

function drawMachines(model) {
  const f = S.fit, here = activeId();
  $("#stage").innerHTML = model.map(m => {
    const b = bbox(m.rects), primary = m.rects.find(r => r.primary) || m.rects[0];
    const cls = ["machine", !m.online && "off", m.id === here && "here", m.id === S.selected && "selected"].filter(Boolean).join(" ");
    return `<div class="${cls}" data-id="${m.id}" style="left:${b.x * f.scale + f.ox}px;top:${b.y * f.scale + f.oy}px;width:${b.w * f.scale}px;height:${b.h * f.scale}px">${m.rects.map(r => {
      const w = r.w * f.scale, h = r.h * f.scale;
      return `<div class="mon ${w < 120 || h < 118 ? "small" : ""}" style="left:${(r.x - b.x) * f.scale}px;top:${(r.y - b.y) * f.scale}px;width:${w}px;height:${h}px"><div class="glass">
        ${r === primary ? `<b>${portOf(m.id)}</b><span class="mn">${esc(m.name)}</span>${m.id === here ? svg("cursor") : ""}` : ""}<span class="mr">${r.w}×${r.h}</span></div></div>`;
    }).join("")}</div>`;
  }).join("");
}

function renderDesk() {
  const desk = $("#desk"), model = layoutModel();
  S.fit = computeFit(model, desk.clientWidth, desk.clientHeight);
  drawMachines(model);
  drawCrossings(model);
}

function snap(id, raw, model) {
  const me = model.find(m => m.id === id);
  const others = model.filter(m => m.id !== id).flatMap(m => m.rects);
  const local = me.monitors;
  const rectsAt = p => local.map(mo => ({ x: mo.x + p.x, y: mo.y + p.y, w: mo.w, h: mo.h }));
  const thr = 22 / S.fit.scale;
  let p = { x: Math.round(raw.x), y: Math.round(raw.y) };
  let bx = null, by = null;
  for (const r of rectsAt(p)) for (const o of others) {
    for (const d of [o.x + o.w - r.x, o.x - (r.x + r.w), o.x - r.x, o.x + o.w - (r.x + r.w)]) if (Math.abs(d) <= thr && (bx === null || Math.abs(d) < Math.abs(bx))) bx = d;
    for (const d of [o.y + o.h - r.y, o.y - (r.y + r.h), o.y - r.y, o.y + o.h - (r.y + r.h)]) if (Math.abs(d) <= thr && (by === null || Math.abs(d) < Math.abs(by))) by = d;
  }
  if (bx !== null) p.x += bx;
  if (by !== null) p.y += by;
  for (let i = 0; i < 6; i++) {
    let moved = false;
    for (const r of rectsAt(p)) for (const o of others) {
      const ox = overlapLen(r.x, r.w, o.x, o.w), oy = overlapLen(r.y, r.h, o.y, o.h);
      if (ox > 0 && oy > 0) {
        const cands = [[o.x + o.w - r.x, 0], [o.x - (r.x + r.w), 0], [0, o.y + o.h - r.y], [0, o.y - (r.y + r.h)]];
        cands.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        p.x += cands[0][0]; p.y += cands[0][1];
        moved = true;
      }
    }
    if (!moved) break;
  }
  return p;
}

function bindDesk() {
  const stage = $("#stage");
  stage.onpointerdown = e => {
    const el = e.target.closest(".machine");
    if (!el || e.button !== 0) return;
    const model = layoutModel(), m = model.find(x => x.id === el.dataset.id);
    select(m.id);
    $$(".machine").forEach(x => x.classList.toggle("selected", x === el));
    S.drag = { id: m.id, sx: e.clientX, sy: e.clientY, orig: { ...m.pos }, pos: { ...m.pos }, el, model, moved: false };
    el.setPointerCapture(e.pointerId);
    el.classList.add("dragging");
  };
  stage.onpointermove = e => {
    const d = S.drag;
    if (!d) return;
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.moved = true;
    if (!d.moved) return;
    d.pos = snap(d.id, { x: d.orig.x + (e.clientX - d.sx) / S.fit.scale, y: d.orig.y + (e.clientY - d.sy) / S.fit.scale }, d.model);
    const now = layoutModel(), b = bbox(now.find(m => m.id === d.id).rects);
    d.el.style.left = (b.x * S.fit.scale + S.fit.ox) + "px";
    d.el.style.top = (b.y * S.fit.scale + S.fit.oy) + "px";
    drawCrossings(now);
  };
  const end = () => {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    d.el.classList.remove("dragging");
    if (!d.moved) return;
    S.pending[d.id] = d.pos;
    act(() => api("POST", "/api/layout", { positions: { [d.id]: d.pos } })).then(() => { delete S.pending[d.id]; render(true); });
    render(true);
  };
  stage.onpointerup = end;
  stage.onpointercancel = end;
}

function select(id) {
  S.selected = id;
  S.message = null;
  S.forgetArmed = "";
  $$("[data-port]").forEach(b => b.classList.toggle("selected", b.dataset.port === id));
  $$(".machine").forEach(b => b.classList.toggle("selected", b.dataset.id === id));
  renderDisplay();
}

function setOption(key, button) {
  const on = !button.classList.contains("on");
  button.classList.toggle("on", on);
  button.setAttribute("aria-checked", on);
  act(() => api("POST", "/api/options", { [key]: key === "paused" ? !on : on })).then(r => { if (!r) render(true); });
}

function bindPanel() {
  $("#ports").onclick = e => { const b = e.target.closest("[data-port]"); if (b) select(b.dataset.port); };
  document.addEventListener("click", e => { const b = e.target.closest("[data-opt]"); if (b) setOption(b.dataset.opt, b); });
  const hints = Object.fromEntries(SWITCHES.flatMap(([, list]) => list.map(([k, label, text]) => [k, [label, text]])));
  const hint = e => { S.hint = hints[e.target.closest?.("#switches [data-opt]")?.dataset.opt] || null; renderDisplay(); };
  $("#panel").addEventListener("pointerover", hint);
  $("#panel").addEventListener("focusin", hint);
  $("#panel").addEventListener("pointerleave", () => { S.hint = null; renderDisplay(); });
  $("#reconnect").onclick = () => act(() => api("POST", "/api/reconnect")).then(r => r && toast("Reconnecting…"));
  $("#forget").onclick = () => {
    const id = S.selected;
    if (S.forgetArmed === id) { S.forgetArmed = ""; act(() => api("DELETE", "/api/peers/" + id)); return; }
    S.forgetArmed = id;
    toast("Forget removes it from the desk. It comes back if it still has the same key.");
    setTimeout(() => { S.forgetArmed = ""; renderDisplay(); }, 4000);
  };
  $("#setup-open").onclick = () => showSetup(true);
  $("#desk-open").onclick = () => showSetup(false);
  const keys = [["Ctrl", "Alt", "F1", "F4"], ["Ctrl", "Alt", "P"], ["Ctrl", "Alt", "L"], ["Ctrl", "Alt", "R"]], does = ["Jump to a screen", "Crossing on or off", "Lock all", "Reconnect"];
  $("#hints").innerHTML = `<span></span>${keys.map((k, i) => `<div>${k.map(x => `<kbd>${x}</kbd>`).join("")}${does[i]}</div>`).join("")}`;
  document.addEventListener("keydown", e => { if (e.key === "Escape" && S.setup) showSetup(false); });
}

function showSetup(on) {
  S.setup = on;
  $("#setup").hidden = !on;
  $("#setup-open").toggleAttribute("aria-current", on);
  $("#desk-open").toggleAttribute("aria-current", !on);
  if (on) renderSetup(); else { S.draftKey = null; S.showKey = false; }
}

let resizeT;
window.addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(() => render(true), 80); });

const state = (label, on, yes, no, title) => `<div class="fact" title="${esc(title)}"><span>${label}</span><b class="${on ? "ok" : ""}">${on ? yes : no}</b></div>`;

function renderSetup() {
  const st = S.st, o = st.options;
  $("#setup").innerHTML = `
    <section class="panel">
      <h2>Key</h2>
      <p>Encrypts everything between the machines. Type the same one on all of them.</p>
      <input class="input key" id="key" aria-label="Key" type="${S.showKey ? "text" : "password"}" value="${esc(S.draftKey ?? st.key)}" spellcheck="false" autocomplete="off">
      <div class="row"><button class="btn" id="key-eye">${S.showKey ? "Hide" : "Show"}</button><button class="btn" id="key-copy">Copy</button><button class="btn" id="key-new">New key</button><button class="btn primary" id="key-save" ${S.draftKey === null ? "disabled" : ""}>Save</button></div>
      <div class="fact"><span>Fingerprint, equal on every machine</span><b class="px">${esc(st.fingerprint)}</b></div>
    </section>
    <section class="panel">
      <h2>This machine</h2>
      <div class="row"><input class="input" id="name" aria-label="Name of this machine" maxlength="32" value="${esc(st.self.name)}" spellcheck="false"><button class="btn" id="save-name">Rename</button></div>
      <h2>Connect by address</h2>
      <p>For machines that do not find each other, such as one on cable and one on another Wi-Fi network.</p>
      <div class="row"><input class="input" id="addr" aria-label="Address" placeholder="192.168.0.12" spellcheck="false"><button class="btn" id="add-addr">Add</button></div>
      ${st.manual.map(a => `<div class="fact"><span>${esc(a)}</span><button class="link" data-unmanual="${esc(a)}">Remove</button></div>`).join("")}
      <h2>Largest file copy</h2>
      <div class="row"><input class="input num" id="limit" aria-label="Largest file copy in MB" type="number" min="1" max="65536" value="${o.fileLimitMB}"><span>MB</span></div>
    </section>
    <section class="panel">
      <h2>Windows</h2>
      ${rocker("autostart", "Start with Windows", o.autostart)}
      ${rocker("remoteUAC", "Answer administrator prompts from another machine", o.remoteUAC)}
      <p>The second one is a fallback for when secure control is off. It takes the prompts out of the protected desktop, which weakens them a little.</p>
      ${state("Administrator", st.admin, "Yes", "No", "Without it Windows blocks the mouse and keyboard inside elevated windows.")}
      ${state("Secure control", st.secureInput, "On", "Off", "Reaches the lock screen, administrator prompts and elevated windows of this machine.")}
      ${state("Startup task", st.autostartActive, "Registered", "Missing", "Points to the program below. If you move the file, open it once in the new place.")}
      <p class="path">${esc(st.exe)}</p>
    </section>`;
  bindSetup();
}

function bindSetup() {
  const keyIn = $("#key");
  keyIn.oninput = () => { S.draftKey = keyIn.value; $("#key-save").disabled = false; };
  keyIn.onkeydown = e => { if (e.key === "Enter") $("#key-save").click(); };
  $("#key-eye").onclick = () => { S.showKey = !S.showKey; renderSetup(); };
  $("#key-copy").onclick = () => navigator.clipboard.writeText(keyIn.value).then(() => toast("Key copied"));
  $("#key-new").onclick = async () => {
    const r = await act(() => api("GET", "/api/key/new"));
    if (!r) return;
    S.draftKey = r.key; S.showKey = true; renderSetup();
    toast("New key ready. Save it and type it on the other machine.");
  };
  $("#key-save").onclick = async () => {
    const r = await act(() => api("POST", "/api/key", { key: keyIn.value }));
    if (r) { S.draftKey = null; renderSetup(); toast("Key saved. Reconnecting…"); }
  };
  $("#save-name").onclick = () => act(() => api("POST", "/api/name", { name: $("#name").value })).then(r => r && toast("Name saved"));
  $("#name").onkeydown = e => { if (e.key === "Enter") $("#save-name").click(); };
  const add = () => act(() => api("POST", "/api/manual", { addr: $("#addr").value })).then(r => r && toast("Address added. Connecting…"));
  $("#add-addr").onclick = add;
  $("#addr").onkeydown = e => { if (e.key === "Enter") add(); };
  $$("[data-unmanual]").forEach(b => b.onclick = () => act(() => api("DELETE", "/api/manual?addr=" + encodeURIComponent(b.dataset.unmanual))));
  $("#limit").onchange = e => act(() => api("POST", "/api/options", { fileLimitMB: +e.target.value || 1 }));
}

let onboardKey = "";
function showOnboarding() {
  if ($("#onboard")) return;
  const ob = document.createElement("div");
  ob.id = "onboard";
  ob.innerHTML = `<div class="ob-device modal">
      <div class="ob-view"><canvas class="ob-cv"></canvas></div>
      <div class="ob-form">
        <h1>One keyboard and mouse for every machine</h1>
        <label for="ob-name">Name of this machine</label>
        <input class="input" id="ob-name" maxlength="32" spellcheck="false" value="${esc(S.st.self.name)}">
        <div class="ob-mode seg" id="ob-mode"><button data-v="new" class="on">First machine</button><button data-v="join">I already have a key</button></div>
        <label for="ob-key" id="ob-key-label"></label>
        <div class="row"><input class="input key" id="ob-key" spellcheck="false" autocomplete="off" readonly><button class="btn" id="ob-copy">Copy</button></div>
        <p id="ob-hint"></p>
        <button class="btn primary" id="ob-go">Connect</button>
      </div>
    </div>`;
  document.body.appendChild(ob);
  Twins.attach($(".ob-cv", ob), { line: 1, speed: 0.5 });
  const keyIn = $("#ob-key", ob);
  const setMode = async mode => {
    if (mode === "new") {
      if (!onboardKey) { const r = await act(() => api("GET", "/api/key/new")); onboardKey = r ? r.key : ""; }
      keyIn.value = onboardKey; keyIn.readOnly = true;
      $("#ob-key-label", ob).textContent = "Key";
      $("#ob-hint", ob).textContent = "Copy it or write it down: the other machine asks for it.";
      $("#ob-copy", ob).style.display = "";
    } else {
      keyIn.value = ""; keyIn.readOnly = false; keyIn.focus();
      $("#ob-key-label", ob).textContent = "Key of the other machine";
      $("#ob-hint", ob).textContent = "It is in Setup, under Key, on the machine that already runs Nemesis.";
      $("#ob-copy", ob).style.display = "none";
    }
  };
  $("#ob-mode", ob).onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    $$("#ob-mode button", ob).forEach(x => x.classList.toggle("on", x === b));
    setMode(b.dataset.v);
  };
  $("#ob-copy", ob).onclick = () => navigator.clipboard.writeText(keyIn.value).then(() => toast("Key copied"));
  const submit = async () => {
    const goBtn = $("#ob-go", ob);
    goBtn.disabled = true;
    const r = await act(() => api("POST", "/api/onboard", { name: $("#ob-name", ob).value, key: keyIn.value }));
    goBtn.disabled = false;
    if (r) toast("Ready. Looking for the other machines…");
  };
  $("#ob-go", ob).onclick = submit;
  keyIn.onkeydown = e => { if (e.key === "Enter") submit(); };
  setMode("new");
}

function hideOnboarding() {
  const ob = $("#onboard");
  if (!ob || ob.classList.contains("out")) return;
  ob.classList.add("out");
  setTimeout(() => ob.remove(), 200);
}

function connectEvents() {
  const es = new EventSource("/api/events?t=" + encodeURIComponent(TOKEN));
  es.onmessage = e => {
    const ev = JSON.parse(e.data);
    if (ev.type === "state") { S.st = ev.data; render(false); }
    const bar = $(".offline-bar"); if (bar) bar.remove();
  };
  es.onerror = () => {
    if (!$(".offline-bar")) {
      const bar = document.createElement("div");
      bar.className = "offline-bar";
      bar.textContent = "Nemesis is not answering. Open it again from the tray icon.";
      document.body.appendChild(bar);
    }
  };
}

(async () => {
  try {
    S.st = await api("GET", "/api/state");
    S.selected = S.st.self.id;
    Twins.attach($("#logo"), { line: 1.1 });
    bindDesk();
    bindPanel();
    render(true);
  } catch (e) {
    toast(e.message, "error", 10000);
  }
  connectEvents();
})();
