// The web app from the brief: friends list with live status, "Regarder" button,
// stream links and the QR code to scan with a phone. Plain HTML + fetch, served by the API.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Invade design system (nightly green), served at /invade.css.
export const invadeCss = readFileSync(new URL('./invade.css', import.meta.url), 'utf8');
// Content hash in the link, so browsers fetch the new file after each change despite the cache header.
const cssVersion = createHash('sha256').update(invadeCss).digest('hex').slice(0, 10);

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Grafana dashboard embedded in kiosk mode (read-only for visitors), plus a link to open it whole.
function supervision(grafana: string) {
  if (!grafana) return '';
  const dash = `${grafana}/d/lol-watch/lol-watch?orgId=1&refresh=10s&from=now-30m&to=now`;
  return `
<section class="panel" id="supervision">
  <div class="panel-head spread"><h2>Supervision</h2><a class="btn sm" href="${escAttr(dash)}" target="_blank" rel="noopener">Ouvrir Grafana</a></div>
  <p class="quiet" style="margin:0 0 12px">Grafana : PC de stream, sessions, débit vidéo du relais, CPU et mémoire du serveur et des conteneurs.</p>
  <iframe class="grafana" src="${escAttr(dash + '&kiosk')}" title="Tableau de bord Grafana" loading="lazy"></iframe>
  <a class="btn primary grafana-open" href="${escAttr(dash)}" target="_blank" rel="noopener">Ouvrir le tableau de bord Grafana</a>
</section>`;
}

export function webPage(grafana = '') {
  return `<!doctype html>
<html lang="fr" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LoL Watch</title>
<link rel="stylesheet" href="/invade.css?v=${cssVersion}">
<style>
/* This page's layout on top of the Invade system (invade.css). Offline friends get a neutral dot. */
.dot:not(.live){background:var(--text-4)}
.badge i{width:6px;height:6px;border-radius:50%;background:currentColor}
.row .name{flex:1;min-width:0;font-weight:600}.row .name small{display:block;font-weight:500}
#add{display:flex;gap:8px;margin-bottom:8px}
.err{color:var(--loss);font-size:var(--fs-small);min-height:16px;margin-bottom:4px}
.qr{width:200px;height:200px;margin:12px auto 4px;padding:10px;background:#fff;border-radius:var(--r-md);box-shadow:var(--media-cast)}
.shead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}.shead h3{min-width:0;overflow-wrap:anywhere}
.shead .badge{max-width:100%;white-space:normal;height:auto;min-height:22px;line-height:1.3}
.page-head{flex-wrap:wrap;row-gap:8px}.page-head .page-context{white-space:normal}
.player{position:relative;aspect-ratio:16/9;overflow:hidden;background:var(--ink-0);border-radius:var(--r-md);box-shadow:var(--inset-shadow)}
.player video{display:block;width:100%;height:100%;object-fit:contain;background:var(--ink-0)}
.player .wait{position:absolute;inset:0;display:grid;place-items:center;margin:0;max-width:none;padding:16px;text-align:center;font-size:var(--fs-small);color:var(--text-3);background:var(--ink-0)}
[hidden]{display:none!important}
.share{margin-top:12px}.share summary{cursor:pointer;font-size:var(--fs-small);font-weight:600;color:var(--text-2);padding:6px 0;list-style-position:inside}.share summary:hover{color:var(--text-1)}
.share dl{margin-top:8px}
dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;margin:12px 0 0}dt{font-size:var(--fs-small);color:var(--text-3)}dd{margin:0;min-width:0}dd code{word-break:break-all}
.page-wrap{padding:32px 0 48px}
.grafana{display:block;width:100%;height:1250px;border:0;border-radius:var(--r-md);background:var(--ink-0);box-shadow:var(--inset-shadow)}
.pc .badge{flex:none}.pc.off .name{color:var(--text-3)}
.grafana-open{display:none}
@media (max-width:720px){
  .page-wrap{padding:16px 0 32px}
  .container{padding-inline:12px}
  .page-head{gap:4px 10px}.page-head h1{font-size:22px}
  .page-head .page-context{flex-basis:100%;order:3;font-size:var(--fs-small)}
  .page-head .page-actions{margin-left:auto}
  .grid-2{display:flex;flex-direction:column;gap:16px}
  body.watching #watch{order:-1}
  .panel{padding:16px}
  #add .input{min-height:44px;font-size:16px}#add .btn{min-height:44px}
  .row{min-height:52px}.row .btn.sm{min-height:36px;padding-inline:14px}
  .player{border-radius:var(--r-sm)}
  .grafana{display:none}.grafana-open{display:flex;width:100%;justify-content:center;min-height:44px}
  #supervision .panel-head .btn{display:none}
}
</style></head><body class="ground-page">
<div class="container page-wrap stack gap-16">
<div class="page-head" style="padding:0">
  <h1>LoL Watch</h1>
  <span class="page-context">Regarder la partie d’un ami sur son téléphone</span>
  <div class="page-actions"><span id="agents" class="badge lg"><i></i>Agents…</span></div>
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

<section class="panel" id="pcs">
  <div class="panel-head"><h2>PC de stream</h2><span class="quiet" id="pcsCount"></span></div>
  <div class="rows" id="agentList"><p class="quiet">Chargement…</p></div>
</section>
${supervision(grafana)}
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
// Riot's gameLength is refreshed rarely: count from the start time when Riot gives it.
const mins = (g) => { const sec = g.startedAt > 0 ? (Date.now() - g.startedAt) / 1000 : g.lengthSec; return sec > 0 ? Math.floor(sec / 60) + ' min' : 'chargement'; };
let current = localStorage.getItem('session');

async function loadFriends() {
  try {
    const { friends } = await api('/api/friends');
    $('#friends').innerHTML = friends.length ? friends.map((f) => \`
      <div class="row"><span class="dot \${f.live ? 'live' : ''}"></span>
        <span class="name">\${esc(f.riotId)}<small>\${f.error ? esc(f.error) : f.live ? 'En partie · ' + esc(f.game.gameMode) + ' · ' + mins(f.game) : 'Pas en partie'}</small></span>
        \${f.live ? \`<button class="btn sm" data-watch="\${f.puuid}">\${f.sessionId ? 'Rejoindre' : 'Regarder'}</button>\` : ''}
        <button class="btn ghost sm" data-del="\${f.puuid}" title="Retirer" aria-label="Retirer">✕</button></div>\`).join('')
      : '<p class="quiet">Ajoute un ami avec son Riot ID.</p>';
  } catch (e) { $('#friends').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

async function loadAgents() {
  const { agents } = await api('/api/agents').catch(() => ({ agents: [] }));
  const on = agents.filter((a) => a.online);
  const free = on.filter((a) => !a.sessionId);
  $('#agents').className = 'badge lg ' + (free.length ? 'brand' : on.length ? 'warn' : 'loss');
  $('#agents').innerHTML = '<i></i>' + (on.length ? \`\${on.length} PC en ligne · \${free.length} libre(s)\` : 'Aucun PC agent connecté');
  const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; };
  $('#pcsCount').textContent = agents.length ? on.length + ' / ' + agents.length + ' en ligne' : '';
  $('#agentList').innerHTML = agents.length ? agents.map((a) => {
    const st = !a.online ? ['off', 'Hors ligne', 'vu il y a ' + ago(a.lastSeen)] : a.sessionId ? ['busy', 'En diffusion', 'session ' + a.sessionId.replace('session-', '')] : ['free', 'Libre', 'prêt à lancer une partie'];
    return \`<div class="row pc \${st[0]}"><span class="dot \${a.online ? 'live' : ''}"></span>
      <span class="name">\${esc(a.name || a.id)}<small>\${st[2]}</small></span>
      <span class="badge \${st[0] === 'free' ? 'brand' : st[0] === 'busy' ? 'warn' : ''}"><i></i>\${st[1]}</span></div>\`;
  }).join('') : '<p class="quiet">Aucun PC de stream ne s’est connecté. Lancer l’agent sur le PC qui a LoL et OBS.</p>';
}

const labels = { pending: ['En attente d’un PC', 'warn'], launching: ['Lancement du spectateur', 'warn'], streaming: ['Connexion au flux', 'warn'], ended: ['Terminée', ''], error: ['Erreur', 'loss'] };
const hints = { pending: 'Tous les PC de stream sont occupés : la partie démarre dès qu’un PC se libère.', launching: 'Riot impose parfois un délai de 2 à 3 minutes avant d’ouvrir le spectateur.', streaming: 'Le PC envoie la vidéo, le lecteur se connecte…' };

// WHEP player in the page. It lives outside the panel's 3-second refresh so the video never restarts.
let pc = null, pcFor = null, retry = null;
function stopPlayer() {
  clearTimeout(retry); retry = null;
  if (pc) pc.close();
  pc = null; pcFor = null;
  const v = $('#video'); if (v) v.srcObject = null;
}
async function startPlayer(whep, id) {
  if (pcFor === id) return;
  stopPlayer(); pcFor = id;
  const peer = new RTCPeerConnection();
  pc = peer;
  peer.addTransceiver('video', { direction: 'recvonly' });
  peer.addTransceiver('audio', { direction: 'recvonly' });
  peer.ontrack = (e) => { const v = $('#video'); if (v && v.srcObject !== e.streams[0]) { v.srcObject = e.streams[0]; v.play().catch(() => {}); } };
  const again = () => { if (pc === peer) { stopPlayer(); retry = setTimeout(loadSession, 3000); } };
  peer.onconnectionstatechange = () => { if (['failed', 'disconnected'].includes(peer.connectionState)) again(); };
  try {
    await peer.setLocalDescription(await peer.createOffer());
    // Send the offer once the candidates are gathered (at most 2 s): MediaMTX gets them all at once.
    await new Promise((r) => { if (peer.iceGatheringState === 'complete') return r(); peer.onicegatheringstatechange = () => peer.iceGatheringState === 'complete' && r(); setTimeout(r, 2000); });
    const res = await fetch(whep, { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: peer.localDescription.sdp });
    if (!res.ok) throw new Error('WHEP ' + res.status);
    await peer.setRemoteDescription({ type: 'answer', sdp: await res.text() });
  } catch { again(); }
}

let shown = null, lastActive = null;
async function loadSession() {
  if (!current) return;
  let s;
  try { s = await api('/api/sessions/' + current); } catch { current = null; localStorage.removeItem('session'); stopPlayer(); return; }
  const active = ['pending', 'launching', 'streaming'].includes(s.status);
  document.body.classList.toggle('watching', active);
  // The friends list says « Rejoindre » while a session runs: refresh it as soon as this one ends.
  if (!active && lastActive === s.id) loadFriends();
  lastActive = active ? s.id : null;
  const live = s.status === 'streaming' && s.publishing;
  if (shown !== s.id) {
    shown = s.id; stopPlayer();
    $('#session').innerHTML = \`
      <div class="shead" id="shead"></div>
      <div class="player" id="playerBox"><video id="video" playsinline autoplay muted controls></video><p class="wait" id="wait"></p></div>
      <div id="sinfo"></div>\`;
  }
  const playing = live && $('#video').srcObject;
  const [label, tone] = playing ? ['En direct', 'brand'] : labels[s.status];
  const set = (sel, html) => { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; return true; } return false; };
  set('#shead', \`<h3>\${esc(s.riotId)}</h3><span class="badge lg \${tone}"><i></i>\${label}</span>\`);
  $('#playerBox').hidden = !active;
  $('#wait').hidden = !!playing;
  $('#wait').textContent = hints[s.status] ?? '';
  if (live) startPlayer(s.urls.whep, s.id); else stopPlayer();
  const changed = set('#sinfo', \`
    \${s.error ? '<p class="err">' + esc(s.error) + '</p>' : ''}
    \${active ? \`
      <details class="share">
        <summary>Ouvrir sur un autre appareil</summary>
        <img class="qr" src="\${s.qr}" alt="QR code du lecteur">
        <dl>
          <dt>Lecteur</dt><dd><a href="/watch/\${s.id}" target="_blank"><code>\${esc(location.origin + '/watch/' + s.id)}</code></a></dd>
          <dt>MediaMTX</dt><dd><a href="\${s.urls.player}" target="_blank"><code>\${esc(s.urls.player)}</code></a></dd>
          <dt>WHEP</dt><dd><code>\${esc(s.urls.whep)}</code></dd>
          <dt>Partie</dt><dd><code>\${s.platformId} \${s.gameId}</code></dd>
        </dl>
      </details>
      <div class="panel-foot"><button class="btn danger" id="stop">Arrêter la diffusion</button></div>\` : ''}\`);
  if (!changed) return;
  const shareOpen = localStorage.getItem('share') ?? (matchMedia('(min-width: 900px)').matches ? '1' : '0');
  if ($('.share') && shareOpen === '1') $('.share').open = true;
  $('.share')?.addEventListener('toggle', (e) => localStorage.setItem('share', e.target.open ? '1' : '0'));
  $('#stop')?.addEventListener('click', async () => { stopPlayer(); await api('/api/sessions/' + s.id, { method: 'DELETE' }); loadSession(); loadFriends(); });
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

// Player page the QR code opens (/watch/:id). MediaMTX's own page only says « stream not found » while
// Riot delays the spectator; this one explains each step, starts the video by itself and retries.
export function watchPage(sessionId: string) {
  const id = JSON.stringify(sessionId).replace(/</g, '\u003c');
  return `<!doctype html>
<html lang="fr" data-theme="dark"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>LoL Watch · Lecteur</title>
<link rel="stylesheet" href="/invade.css?v=${cssVersion}">
<style>
body{min-height:100vh}
.wrap{max-width:960px;margin:0 auto;padding:20px 16px 32px}
.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
.head h1{font-size:var(--fs-h4, 18px);margin:0;overflow-wrap:anywhere}
.badge{max-width:100%;white-space:normal;height:auto;min-height:22px;line-height:1.3}
.badge i{width:6px;height:6px;border-radius:50%;background:currentColor}
.player{position:relative;aspect-ratio:16/9;overflow:hidden;background:var(--ink-0);border-radius:var(--r-md);box-shadow:var(--inset-shadow)}
.player video{display:block;width:100%;height:100%;object-fit:contain;background:var(--ink-0)}
.msg{position:absolute;inset:0;display:grid;place-content:center;gap:8px;padding:20px;text-align:center;background:var(--ink-0)}
.msg strong{font-size:var(--fs-body, 15px);color:var(--text-1)}
.msg span{font-size:var(--fs-small);color:var(--text-3);max-width:46ch;margin:0 auto}
.spin{width:22px;height:22px;margin:0 auto 4px;border-radius:50%;border:2px solid var(--text-4);border-top-color:var(--brand, #3cc98a);animation:s 1s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}
.foot{margin-top:12px;font-size:var(--fs-small);color:var(--text-3)}
.foot a{color:var(--text-2)}
[hidden]{display:none!important}
</style></head><body class="ground-page">
<div class="wrap">
  <div class="head"><h1 id="who">LoL Watch</h1><span id="badge" class="badge lg warn"><i></i>Chargement…</span></div>
  <div class="player">
    <video id="video" playsinline autoplay muted controls></video>
    <div class="msg" id="msg"><div class="spin" id="spin"></div><strong id="title">Chargement…</strong><span id="text"></span></div>
  </div>
  <p class="foot">La vidéo démarre en muet : touche le haut-parleur pour le son. <a href="/">Retour à LoL Watch</a></p>
</div>
<script>
const id = ${id};
const $ = (s) => document.querySelector(s);
let pc = null, retry = null, done = false;
function show(title, text, tone, label, spinning) {
  $('#msg').hidden = false;
  $('#title').textContent = title;
  $('#text').textContent = text || '';
  $('#spin').hidden = !spinning;
  $('#badge').className = 'badge lg ' + tone;
  $('#badge').innerHTML = '<i></i>' + label;
}
function stopPlayer() { if (pc) pc.close(); pc = null; $('#video').srcObject = null; }
async function play(whep) {
  if (pc) return;
  const peer = new RTCPeerConnection();
  pc = peer;
  peer.addTransceiver('video', { direction: 'recvonly' });
  peer.addTransceiver('audio', { direction: 'recvonly' });
  peer.ontrack = (e) => {
    const v = $('#video');
    if (v.srcObject !== e.streams[0]) { v.srcObject = e.streams[0]; v.play().catch(() => {}); }
    $('#msg').hidden = true;
    $('#badge').className = 'badge lg brand'; $('#badge').innerHTML = '<i></i>En direct';
  };
  peer.onconnectionstatechange = () => {
    if (pc === peer && ['failed', 'disconnected'].includes(peer.connectionState)) {
      stopPlayer();
      show('Connexion perdue', 'Reconnexion au flux…', 'warn', 'Reconnexion', true);
    }
  };
  try {
    await peer.setLocalDescription(await peer.createOffer());
    await new Promise((r) => { if (peer.iceGatheringState === 'complete') return r(); peer.onicegatheringstatechange = () => peer.iceGatheringState === 'complete' && r(); setTimeout(r, 2000); });
    const res = await fetch(whep, { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: peer.localDescription.sdp });
    if (!res.ok) throw new Error('WHEP ' + res.status);
    await peer.setRemoteDescription({ type: 'answer', sdp: await res.text() });
  } catch {
    if (pc === peer) stopPlayer();
    show('Le flux n’est pas encore disponible', 'Nouvelle tentative dans quelques secondes…', 'warn', 'Connexion', true);
  }
}
async function tick() {
  let s;
  try {
    const r = await fetch('/api/sessions/' + encodeURIComponent(id));
    if (r.status === 404) {
      done = true; stopPlayer();
      return show('Diffusion introuvable', 'Elle est peut-être terminée depuis longtemps. Relance « Regarder » depuis LoL Watch.', 'loss', 'Introuvable', false);
    }
    s = await r.json();
  } catch {
    return show('Serveur injoignable', 'Vérifie ta connexion. Nouvelle tentative dans quelques secondes…', 'warn', 'Hors connexion', true);
  }
  $('#who').textContent = s.riotId;
  document.title = s.riotId + ' · LoL Watch';
  if (s.status === 'pending') { stopPlayer(); return show('En attente d’un PC de stream', 'Tous les PC sont occupés : la partie démarre dès qu’un PC se libère.', 'warn', 'En attente', true); }
  if (s.status === 'launching') { stopPlayer(); return show('Le spectateur se lance', 'Riot impose un délai de 2 à 3 minutes avant d’ouvrir la partie. La vidéo démarrera toute seule, garde cette page ouverte.', 'warn', 'Lancement', true); }
  if (s.status === 'ended') { done = true; stopPlayer(); return show('Diffusion terminée', s.error || 'La partie est finie ou la diffusion a été arrêtée.', '', 'Terminée', false); }
  if (s.status === 'error') { done = true; stopPlayer(); return show('La diffusion a échoué', s.error || 'Erreur inconnue.', 'loss', 'Erreur', false); }
  if (!s.publishing) { stopPlayer(); return show('Le PC démarre la diffusion', 'La vidéo arrive dans quelques secondes…', 'warn', 'Démarrage', true); }
  if (!pc) { show('Connexion au flux…', '', 'warn', 'Connexion', true); play(s.urls.whep); }
}
async function loop() { await tick(); if (!done) retry = setTimeout(loop, 3000); }
loop();
</script>
</body></html>`;
}
