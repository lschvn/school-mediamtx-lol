// The web app from the brief: friends list with live status, "Regarder" button,
// stream links and the QR code to scan with a phone. Plain HTML + fetch, served by the API.

import { readFileSync } from 'node:fs';

// Invade design system (nightly green), served at /invade.css.
export const invadeCss = readFileSync(new URL('./invade.css', import.meta.url), 'utf8');

export function webPage() {
  return `<!doctype html>
<html lang="fr" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LoL Watch</title>
<link rel="stylesheet" href="/invade.css">
<style>
/* Pieces of the Invade system missing from the copy received (badges), plus this page's layout. */
.badge{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:var(--r-sm);font-size:var(--fs-tiny);font-weight:650;color:var(--text-2);background:var(--surface-2);box-shadow:var(--hi)}
.badge.brand{color:var(--brand-hi);background:var(--brand-a16)}
.badge.warn{color:var(--warn);background:rgb(var(--warn-rgb) / .12)}
.badge.loss{color:var(--loss);background:rgb(var(--loss-rgb) / .12)}
.badge i{width:6px;height:6px;border-radius:50%;background:currentColor}
.dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--text-4)}.dot.live{background:var(--brand)}
.row .name{flex:1;min-width:0;font-weight:600}.row .name small{display:block;font-weight:500}
#add{display:flex;gap:8px;margin-bottom:8px}
.err{color:var(--loss);font-size:var(--fs-small);min-height:16px;margin-bottom:4px}
.qr{width:220px;height:220px;margin:4px auto 8px;padding:10px;background:#fff;border-radius:var(--r-md);box-shadow:var(--media-cast)}
dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;margin:12px 0 0}dt{font-size:var(--fs-small);color:var(--text-3)}dd{margin:0;min-width:0}dd code{word-break:break-all}
.page-wrap{padding:32px 0 48px}
</style></head><body class="ground-page">
<div class="container page-wrap stack gap-16">
<div class="page-head" style="padding:0">
  <h1>LoL Watch</h1>
  <span class="page-context">Regarder la partie d’un ami sur son téléphone</span>
  <div class="page-actions"><span id="agents" class="badge"><i></i>Agents…</span></div>
</div>

<div class="grid-2">
<section class="panel">
  <div class="panel-head"><h2>Amis</h2></div>
  <form id="add"><input class="input" id="riotId" placeholder="Pseudo#TAG" autocomplete="off" required><button class="btn primary">Ajouter</button></form>
  <p class="err" id="addErr"></p>
  <div class="rows" id="friends"><p class="quiet">Chargement…</p></div>
</section>

<section class="panel lit" id="watch">
  <div class="panel-head"><h2>Diffusion</h2></div>
  <div id="session"><p class="quiet">Choisis un ami en partie et clique sur « Regarder ».</p></div>
</section>
</div>
</div>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const api = async (path, opts = {}) => {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json' } });
  const body = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(body?.error || res.status);
  return body;
};
const mins = (sec) => sec > 0 ? Math.floor(sec / 60) + ' min' : 'chargement';
let current = localStorage.getItem('session');

async function loadFriends() {
  try {
    const { friends } = await api('/api/friends');
    $('#friends').innerHTML = friends.length ? friends.map((f) => \`
      <div class="row"><span class="dot \${f.live ? 'live' : ''}"></span>
        <span class="name">\${esc(f.riotId)}<small>\${f.error ? esc(f.error) : f.live ? 'En partie · ' + esc(f.game.gameMode) + ' · ' + mins(f.game.lengthSec) : 'Hors ligne'}</small></span>
        \${f.live ? \`<button class="btn sm" data-watch="\${f.puuid}">\${f.sessionId ? 'Rejoindre' : 'Regarder'}</button>\` : ''}
        <button class="btn ghost sm" data-del="\${f.puuid}" title="Retirer" aria-label="Retirer">✕</button></div>\`).join('')
      : '<p class="quiet">Ajoute un ami avec son Riot ID.</p>';
  } catch (e) { $('#friends').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

async function loadAgents() {
  const { agents } = await api('/api/agents').catch(() => ({ agents: [] }));
  const on = agents.filter((a) => a.online);
  const free = on.filter((a) => !a.sessionId);
  $('#agents').className = 'badge ' + (free.length ? 'brand' : on.length ? 'warn' : 'loss');
  $('#agents').innerHTML = '<i></i>' + (on.length ? \`\${on.length} PC en ligne · \${free.length} libre(s)\` : 'Aucun PC agent connecté');
}

const labels = { pending: ['En attente d’un PC', 'warn'], launching: ['Lancement du spectateur', 'warn'], streaming: ['En direct', 'brand'], ended: ['Terminée', ''], error: ['Erreur', 'loss'] };

async function loadSession() {
  if (!current) return;
  let s;
  try { s = await api('/api/sessions/' + current); } catch { current = null; localStorage.removeItem('session'); return; }
  const [label, tone] = labels[s.status];
  const live = s.status === 'streaming' && s.publishing;
  $('#session').innerHTML = \`
    <div class="spread"><h3>\${esc(s.riotId)}</h3><span class="badge \${live ? 'brand' : tone}"><i></i>\${live ? 'En direct' : label}</span></div>
    \${s.error ? '<p class="err">' + esc(s.error) + '</p>' : ''}
    \${['pending','launching','streaming'].includes(s.status) ? \`
      <img class="qr" src="\${s.qr}" alt="QR code du lecteur">
      <p class="quiet" style="text-align:center;margin:0 auto">Scanne pour regarder sur ton téléphone</p>
      <dl>
        <dt>Lecteur</dt><dd><a href="\${s.urls.player}" target="_blank"><code>\${esc(s.urls.player)}</code></a></dd>
        <dt>WHEP</dt><dd><code>\${esc(s.urls.whep)}</code></dd>
        <dt>WHIP</dt><dd><code>\${esc(s.urls.whip)}</code></dd>
        <dt>Partie</dt><dd><code>\${s.platformId} \${s.gameId}</code></dd>
      </dl>
      <div class="panel-foot"><button class="btn danger" id="stop">Arrêter la diffusion</button></div>\` : ''}\`;
  $('#stop')?.addEventListener('click', async () => { await api('/api/sessions/' + s.id, { method: 'DELETE' }); loadSession(); loadFriends(); });
}

$('#add').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#addErr').textContent = '';
  try { await api('/api/friends', { method: 'POST', body: JSON.stringify({ riotId: $('#riotId').value }) }); $('#riotId').value = ''; loadFriends(); }
  catch (err) { $('#addErr').textContent = err.message; }
});

$('#friends').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.del) { await api('/api/friends/' + b.dataset.del, { method: 'DELETE' }); return loadFriends(); }
  if (b.dataset.watch) {
    b.disabled = true;
    try {
      const s = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ puuid: b.dataset.watch }) });
      current = s.id; localStorage.setItem('session', s.id); loadSession(); loadAgents();
    } catch (err) { alert(err.message); } finally { b.disabled = false; }
  }
});

loadFriends(); loadAgents(); loadSession();
setInterval(loadFriends, 30000); setInterval(loadAgents, 10000); setInterval(loadSession, 3000);
</script></body></html>`;
}
