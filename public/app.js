// The page script. Kept out of index.html so the Content-Security-Policy can forbid inline scripts.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const label = { image_generation:"Image generation", image_editing:"Image editing", video:"Video", audio:"Audio / voice", llm:"LLM", "3d":"3D", media_processing:"Media processing", moderation:"Moderation" };
const vol = { public_api:"Public API", developers:"Developers as users", usage_pricing:"Usage-based pricing", scale_claim:"Scale claim", enterprise:"Enterprise motion" };
const list = (items, f) => items.length ? `<ul>${items.map(f).join("")}</ul>` : `<p class="empty">Nothing found on their pages.</p>`;

const KEY = "callprep-passcode";
const pass = () => localStorage.getItem(KEY);
const authed = (h = {}) => (pass() ? { ...h, authorization: `Bearer ${pass()}` } : h);
// Below the 50-point fit line a "buyer" isn't one: say so in the lists.
const kindLabel = (kind, score) => (kind === "buyer" && score < 50 ? "no fit" : kind);
const who = (by) => (by === "owner" ? "you" : by === "visitor" ? "visitor" : "");
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

async function run(domain, fresh = false) {
  const b = $("#b"); if (b.disabled) return;
  b.disabled = true; b.textContent = "Working…";
  const steps = ["Reading their site", "Asking Claude for quoted facts", "Checking every quote against the page", "Scoring fit"];
  let step = 0;
  $("#out").innerHTML = `<p class="status" id="st">${steps[0]}…</p>`;
  const tick = setInterval(() => { if ($("#st") && step < steps.length - 1) $("#st").textContent = `${steps[++step]}…`; }, 2500);
  try {
    const r = await fetch("/api/brief", { method:"POST", headers: authed({ "content-type":"application/json" }), body: JSON.stringify({ domain, fresh }) });
    const x = await r.json();
    if (!r.ok) { $("#out").innerHTML = `<div class="err">${esc(x.error)}</div>`; return; }
    show(x);
  } catch { $("#out").innerHTML = `<div class="err">Something went wrong. Try again.</div>`; }
  finally { clearInterval(tick); b.disabled = false; b.textContent = "Prep the call"; }
}

// savedAt marks a brief opened from history, so it isn't mistaken for a fresh one.
function verdict(fit) {
  if (fit.kind === "model lab" || fit.kind === "inference seller") return ["Competitor or partner", "rival"];
  if (fit.kind === "hybrid") return ["Qualify first", "qualify"];
  return fit.score >= 50 ? ["Fit", "fit"] : ["No fit", "nofit"];
}
const FLAG = {
  "model lab": "They train their own models and sell access to them: treat as a competitor or a partner, not a prospect.",
  "inference seller": "They sell inference themselves: treat as a competitor or a partner, not a prospect.",
  hybrid: "Their own product runs on generative media, and they also resell model access. Qualify first: buyer, partner or competitor?",
};

// The reason string is "label (+n), label (+n)"; parts without points are flags, shown above.
function points(reason) {
  const rows = reason.split(", ").map((p) => p.match(/^(.*) \(\+(\d+)\)$/)).filter(Boolean);
  return rows.length ? `<ul class="points">${rows.map((m) => `<li><b>+${esc(m[2])}</b>${esc(m[1])}</li>`).join("")}</ul>` : `<ul class="points"><li class="none">${esc(reason)}</li></ul>`;
}

// savedAt marks a brief opened from history or the samples, so it isn't mistaken for a fresh one.
function show(x, savedAt, tag = "Saved run") {
  document.querySelectorAll("[data-sample][aria-current]").forEach((b) => b.removeAttribute("aria-current"));
  const f = x.facts, fit = x.fit;
  const [vText, vClass] = verdict(fit);
  const quotes = [...(f.sells_inference || []).filter((s) => s.is_seller), ...(f.own_models || []).filter((o) => o.trains_own)];
  const ev = (items, fn) => (items.length ? `<ul class="ev">${items.map(fn).join("")}</ul>` : `<p class="empty">Nothing found on their pages.</p>`);
  $("#out").innerHTML = `<article class="card">
    <div class="cardhead">${savedAt ? `<p class="saved">${esc(tag)} · ${esc(when(savedAt))}</p>` : "<span></span>"}<button type="button" class="close" id="close" title="Close this brief" aria-label="Close this brief">×</button></div>
    <div class="top">
      <div><h2>${esc(x.hostname)}</h2><span class="verdict v-${vClass}">${esc(vText)}</span></div>
      <div class="score">${esc(fit.score)}<small>/100</small></div>
      <div class="meter"><span style="width:${Math.max(2, Number(fit.score) || 0)}%;background:var(--${vClass})"></span></div>
    </div>
    ${FLAG[fit.kind] ? `<div class="flag v-${vClass}">${esc(FLAG[fit.kind])}${quotes.map((q) => `<q>${esc(q.quote)}</q>`).join("")}</div>` : ""}
    ${vClass === "rival" ? "" : points(fit.reason)}

    <div class="plan">
      <div class="opener"><h3>Opener angle</h3><p>${fit.opener ? esc(fit.opener[0].toUpperCase() + fit.opener.slice(1)) + "." : vClass === "rival" ? "No pitch: talk partnership, not inference." : "No angle: nothing generative on their pages."}</p></div>
      ${vClass === "rival" ? "" : `<div><h3>Lead with</h3>${list(fit.leadWith, (i) => `<li>${esc(i)}</li>`)}</div>
      <div><h3>Buying group to find</h3>${list(fit.buyingGroup, (i) => `<li>${esc(i)}</li>`)}</div>`}
    </div>

    <h3>What they ship</h3>${ev(f.what_they_ship, (i) => `<li>${esc(i.claim)}<q>${esc(i.quote)}</q></li>`)}
    <h3>Where generative media shows up</h3>${ev(f.modalities, (i) => `<li><span class="tag">${esc(label[i.modality])}</span><q>${esc(i.quote)}</q></li>`)}
    <h3>Volume signals</h3>${ev(f.volume, (i) => `<li><span class="tag">${esc(vol[i.kind])}</span><q>${esc(i.quote)}</q></li>`)}
    <h3>Media models or providers mentioned on their site</h3>${x.providers.length ? x.providers.map((p) => `<span class="tag">${esc(p)}</span>`).join("") : `<p class="empty">None named.</p>`}

    <details><summary>HubSpot preview (not written)</summary><pre>${esc(JSON.stringify(x.hubspotPreview, null, 2))}</pre></details>
    <div class="foot">Read ${x.pages.length} page${x.pages.length === 1 ? "" : "s"}: ${x.pages.map((p) => `<a href="${esc(p)}" target="_blank" rel="noopener">${esc(new URL(p).pathname)}</a>`).join(" ")} · ${esc(x.dropped)} fact${x.dropped === 1 ? "" : "s"} dropped (quote not on their site) · ${esc(x.usage.model)} · ${esc(x.usage.tokens)} tokens${x.usage.costUsd != null ? ` · $${x.usage.costUsd.toFixed(4)}` : ""}${x.cached ? " · cached" : ""}</div>
    ${pass() ? `<p class="again"><button type="button" id="again">Run again</button></p>` : ""}
  </article>`;
  $("#again")?.addEventListener("click", () => { $("#d").value = x.hostname; run(x.hostname, true); });
  $("#close").addEventListener("click", closeBrief);
}

function closeBrief() {
  $("#out").innerHTML = "";
  document.querySelectorAll("[data-sample][aria-current]").forEach((b) => b.removeAttribute("aria-current"));
}

// The bar is pinned, so a brief opened while scrolled down would start hidden under it: bring its top into view.
function reveal() {
  const bar = $("#bar").getBoundingClientRect().bottom;
  const top = $("#out").getBoundingClientRect().top;
  if (top < bar) window.scrollTo({ top: window.scrollY + top - bar - 12, behavior: "smooth" });
}

// Run history opens as a modal on top of the page; the × in its header (or Esc) closes it.
function dialog(title, extra = "") {
  const h = $("#hist");
  h.innerHTML = `<div class="head"><h3>${esc(title)}</h3>${extra}<button type="button" class="close" title="Close" aria-label="Close">×</button></div>`;
  h.querySelector(".head .close").addEventListener("click", () => h.close());
  if (!h.open) h.showModal();
  return h;
}

$("#f").addEventListener("submit", (e) => { e.preventDefault(); run($("#d").value); });

function ownerPanel(msg = "") {
  const h = dialog("Owner");
  h.insertAdjacentHTML("beforeend", `<form id="pf"><input id="pw" type="password" placeholder="Passcode" autocomplete="current-password" required><button>Unlock</button></form>${msg ? `<div class="err">${esc(msg)}</div>` : ""}`);
  $("#pf").addEventListener("submit", (e) => { e.preventDefault(); localStorage.setItem(KEY, $("#pw").value); loadHistory(); });
  $("#pw").focus();
}

async function loadHistory() {
  let r;
  try { r = await fetch("/api/history", { headers: authed() }); } catch { return ownerPanel("Couldn't reach the server. Try again."); }
  if (r.status === 401) { localStorage.removeItem(KEY); return ownerPanel("Wrong passcode."); }
  if (!r.ok) { localStorage.removeItem(KEY); return ownerPanel("History isn't switched on for this site."); }
  const list = await r.json();
  const h = dialog("Run history", `<button type="button" class="linkbtn" id="lock">Lock</button>`);
  h.insertAdjacentHTML("beforeend",
    (list.length ? `<table><tr><th>Domain</th><th>Latest score</th><th>Kind</th><th>Last run</th><th>By</th><th>Runs</th><th></th></tr>${list.map((d) =>
      `<tr><td><button type="button" class="linkbtn" data-host="${esc(d.host)}">${esc(d.host)}</button></td><td>${esc(d.score)}</td><td>${esc(kindLabel(d.kind, d.score))}</td><td>${esc(when(d.createdAt))}</td><td>${esc(who(d.by))}</td><td>${esc(d.runs)}</td><td><button type="button" class="x" data-del-host="${esc(d.host)}" data-runs="${esc(d.runs)}" title="Delete every run of ${esc(d.host)}" aria-label="Delete every run of ${esc(d.host)}">×</button></td></tr>`).join("")}</table>`
      : `<p class="empty">No runs saved yet.</p>`) + `<div id="runs"></div>`);
  $("#lock").addEventListener("click", () => { localStorage.removeItem(KEY); h.close(); h.innerHTML = ""; closeBrief(); });
  h.querySelectorAll("[data-host]").forEach((btn) => btn.addEventListener("click", () => loadRuns(btn.dataset.host)));
  h.querySelectorAll("[data-del-host]").forEach((btn) => btn.addEventListener("click", () => {
    const { delHost: host, runs } = btn.dataset;
    const what = runs === "1" ? `the saved run of ${host}` : `all ${runs} saved runs of ${host}`;
    remove(`/api/history/${encodeURIComponent(host)}`, `Delete ${what}? This can't be undone.`);
  }));
}

// Owner-only, behind the passcode on the server too. Deleting is permanent, so it always asks first.
async function remove(path, question, host) {
  if (!confirm(question)) return;
  let r;
  try { r = await fetch(path, { method: "DELETE", headers: authed() }); } catch { r = null; }
  await loadHistory();
  if (!r || !r.ok) { $("#runs").innerHTML = `<div class="err">Couldn't delete that. Try again.</div>`; return; }
  if (host && $(`[data-host="${CSS.escape(host)}"]`)) loadRuns(host);
}

async function loadRuns(host) {
  const r = await fetch(`/api/history/${encodeURIComponent(host)}`, { headers: authed() });
  if (!r.ok) return loadHistory();
  const runs = await r.json();
  $("#runs").innerHTML = `<div class="sub-head"><h3>Runs of ${esc(host)}</h3><button type="button" class="close" id="runs-close" title="Close the list of runs" aria-label="Close the list of runs">×</button></div><ul>${runs.map((x) =>
    `<li><button type="button" class="linkbtn" data-key="${esc(x.key)}">${esc(when(x.createdAt))}</button> · ${esc(x.score)} · ${esc(kindLabel(x.kind, x.score))}${who(x.by) ? ` · ${esc(who(x.by))}` : ""} <button type="button" class="x" data-del-key="${esc(x.key)}" title="Delete this run" aria-label="Delete this run">×</button></li>`).join("")}</ul>`;
  $("#runs-close").addEventListener("click", () => { $("#runs").innerHTML = ""; });
  $("#runs").querySelectorAll("[data-del-key]").forEach((btn) => btn.addEventListener("click", () =>
    remove(`/api/run/${encodeURIComponent(btn.dataset.delKey)}`, `Delete this run of ${host}? This can't be undone.`, host)));
  $("#runs").querySelectorAll("[data-key]").forEach((btn) => btn.addEventListener("click", async () => {
    const r = await fetch(`/api/run/${encodeURIComponent(btn.dataset.key)}`, { headers: authed() });
    if (!r.ok) return loadHistory();
    const x = await r.json();
    $("#d").value = x.hostname;
    $("#hist").close();
    show(x, x.createdAt);
    reveal();
  }));
}

// The top 10 lookalike prospects: static snapshots in /samples/, in rank order, opened read-only.
// Nothing here touches the private history.
async function loadSamples() {
  let index;
  try { const r = await fetch("/samples/index.json"); if (!r.ok) return; index = await r.json(); } catch { return; }
  if (!Array.isArray(index) || !index.length) return;
  const row = $("#samples");
  row.querySelector(".chips").innerHTML = index.map((s, i) => {
    const [vText, vClass] = verdict(s);
    return `<button type="button" data-sample="${esc(s.host)}" title="${esc(vText)}"><i>${i + 1}</i>${esc(s.host)}<b class="s-${vClass}">${esc(s.score)}</b></button>`;
  }).join("");
  row.hidden = false;
  row.querySelectorAll("[data-sample]").forEach((btn) => btn.addEventListener("click", async () => {
    if ($("#b").disabled) return;
    try {
      const r = await fetch(`/samples/${encodeURIComponent(btn.dataset.sample)}.json`);
      if (!r.ok) throw new Error();
      const x = await r.json();
      show(x, x.createdAt, "Sample brief");
      btn.setAttribute("aria-current", "true");
      reveal();
    } catch { $("#out").innerHTML = `<div class="err">Couldn't open that sample. Try again.</div>`; }
  }));
}
loadSamples();

$("#owner").addEventListener("click", () => (pass() ? loadHistory() : ownerPanel()));
