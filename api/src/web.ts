// The web app from the brief: friends list with live status, "Regarder" button,
// stream links and the QR code to scan with a phone. Plain HTML + fetch, served by the API.

export function webPage() {
  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LoL Watch</title>
<style>
:root{--bg:#09090b;--s1:#111114;--s2:#18181c;--line:#26262c;--t1:#f2f2f3;--t2:#a1a1aa;--t3:#71717a;--live:#ff4655;--ok:#3ddc97;--warn:#f5b84b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t1);font:15px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:980px;margin:0 auto;padding:32px 20px;display:grid;gap:24px;grid-template-columns:1fr 1fr}
@media(max-width:820px){main{grid-template-columns:1fr}}
header{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:12px}
h1{font-size:22px;margin:0;letter-spacing:-.4px}h2{font-size:14px;margin:0 0 12px;color:var(--t2);font-weight:500;text-transform:uppercase;letter-spacing:.6px}
section{background:var(--s1);border:1px solid var(--line);border-radius:14px;padding:18px}
form{display:flex;gap:8px;margin-bottom:14px}
input{flex:1;background:var(--s2);border:1px solid var(--line);border-radius:10px;color:var(--t1);padding:10px 12px;font:inherit}
button{background:var(--t1);color:#000;border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer}
button.sec{background:var(--s2);color:var(--t1);border:1px solid var(--line)}button:disabled{opacity:.45;cursor:default}
ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
li{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--s2);border-radius:10px}
.name{flex:1;min-width:0}.name small{display:block;color:var(--t3);font-size:12px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--t3);flex:none}.dot.live{background:var(--live);box-shadow:0 0 0 4px #ff465522}
.x{background:none;color:var(--t3);padding:4px 8px}
.pill{font-size:12px;padding:3px 8px;border-radius:99px;background:var(--s2);border:1px solid var(--line);color:var(--t2)}
.pill.ok{color:var(--ok)}.pill.err{color:var(--live)}.pill.warn{color:var(--warn)}
#qr{background:#fff;border-radius:12px;padding:10px;width:220px;height:220px;display:block;margin:6px auto 14px}
code{font:12px ui-monospace,monospace;color:var(--t2);word-break:break-all}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0}dt{color:var(--t3);font-size:13px}dd{margin:0}
.muted{color:var(--t3)}.err{color:var(--live);min-height:1.2em;margin:0 0 8px}
</style></head><body>
<main>
<header><h1>LoL Watch</h1><span id="agents" class="pill">Agent…</span></header>

<section>
  <h2>Amis</h2>
  <form id="add"><input id="riotId" placeholder="Pseudo#TAG" autocomplete="off" required><button>Ajouter</button></form>
  <p class="err" id="addErr"></p>
  <ul id="friends"><li class="muted">Chargement…</li></ul>
</section>

<section id="watch">
  <h2>Diffusion</h2>
  <div id="session"><p class="muted">Choisis un ami en partie et clique sur « Regarder ».</p></div>
</section>
</main>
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
      <li><span class="dot \${f.live ? 'live' : ''}"></span>
        <span class="name">\${esc(f.riotId)}<small>\${f.error ? esc(f.error) : f.live ? 'En partie · ' + esc(f.game.gameMode) + ' · ' + mins(f.game.lengthSec) : 'Hors ligne'}</small></span>
        \${f.live ? \`<button data-watch="\${f.puuid}">\${f.sessionId ? 'Rejoindre' : 'Regarder'}</button>\` : ''}
        <button class="x" data-del="\${f.puuid}" title="Retirer">✕</button></li>\`).join('')
      : '<li class="muted">Ajoute un ami avec son Riot ID.</li>';
  } catch (e) { $('#friends').innerHTML = '<li class="err">' + esc(e.message) + '</li>'; }
}

async function loadAgents() {
  const { agents } = await api('/api/agents').catch(() => ({ agents: [] }));
  const on = agents.filter((a) => a.online);
  const free = on.filter((a) => !a.sessionId);
  $('#agents').className = 'pill ' + (free.length ? 'ok' : on.length ? 'warn' : 'err');
  $('#agents').textContent = on.length ? \`\${on.length} PC en ligne · \${free.length} libre(s)\` : 'Aucun PC agent connecté';
}

const labels = { pending: ['En attente d’un PC', 'warn'], launching: ['Lancement du spectateur', 'warn'], streaming: ['En direct', 'ok'], ended: ['Terminée', ''], error: ['Erreur', 'err'] };

async function loadSession() {
  if (!current) return;
  let s;
  try { s = await api('/api/sessions/' + current); } catch { current = null; localStorage.removeItem('session'); return; }
  const [label, tone] = labels[s.status];
  const live = s.status === 'streaming' && s.publishing;
  $('#session').innerHTML = \`
    <p><strong>\${esc(s.riotId)}</strong> <span class="pill \${tone}">\${live ? 'En direct' : label}</span></p>
    \${s.error ? '<p class="err">' + esc(s.error) + '</p>' : ''}
    \${['pending','launching','streaming'].includes(s.status) ? \`
      <img id="qr" src="\${s.qr}" alt="QR code du lecteur">
      <p class="muted" style="text-align:center;margin-top:-6px">Scanne pour regarder sur ton téléphone</p>
      <dl>
        <dt>Lecteur</dt><dd><a href="\${s.urls.player}" target="_blank"><code>\${esc(s.urls.player)}</code></a></dd>
        <dt>WHEP</dt><dd><code>\${esc(s.urls.whep)}</code></dd>
        <dt>WHIP</dt><dd><code>\${esc(s.urls.whip)}</code></dd>
        <dt>Partie</dt><dd><code>\${s.platformId} \${s.gameId}</code></dd>
      </dl>
      <p><button class="sec" id="stop">Arrêter la diffusion</button></p>\` : ''}\`;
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
