// A minimal WHEP (WebRTC playback) client that runs inside the WebView.
// It reports its state and live stats to React Native with postMessage, and
// takes commands (mute, fullscreen, reconnect) through window.ward.

export type PlayerState = 'connecting' | 'playing' | 'offline' | 'error';

export type PlayerStats = {
  width?: number;
  height?: number;
  fps?: number;
  kbps?: number;
  codec?: string;
  packetsLost?: number;
  framesDropped?: number;
  bufferMs?: number;
  rttMs?: number;
  transport?: string;
  remote?: string;
};

export type PlayerMessage =
  | { type: 'state'; state: PlayerState; detail?: string }
  | { type: 'stats'; stats: PlayerStats }
  | { type: 'muted'; muted: boolean };

export function whepPlayerHtml(whep: string) {
  return `<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
html,body{margin:0;height:100%;background:#08070d;overflow:hidden}
video{width:100%;height:100%;object-fit:contain;background:#08070d}
</style></head>
<body>
<video id="v" playsinline autoplay></video>
<script>
const WHEP = ${JSON.stringify(whep)};
const video = document.getElementById('v');
const post = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
let pc = null, session = null, retry = null, statsTimer = null, last = null;

function setState(state, detail) { post({ type: 'state', state, detail }); }

function scheduleRetry() {
  clearTimeout(retry);
  retry = setTimeout(start, 3000);
}

async function stop() {
  clearInterval(statsTimer);
  if (pc) { pc.close(); pc = null; }
  if (session) { fetch(session, { method: 'DELETE' }).catch(() => {}); session = null; }
  last = null;
}

async function start() {
  clearTimeout(retry);
  await stop();
  setState('connecting');
  pc = new RTCPeerConnection();
  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.addTransceiver('audio', { direction: 'recvonly' });
  pc.ontrack = (e) => {
    if (video.srcObject !== e.streams[0]) {
      video.srcObject = e.streams[0];
      video.play().catch(() => { video.muted = true; post({ type: 'muted', muted: true }); video.play(); });
    }
  };
  pc.onconnectionstatechange = () => {
    if (!pc) return;
    if (pc.connectionState === 'connected') { setState('playing'); statsTimer = setInterval(stats, 1000); }
    if (pc.connectionState === 'failed') { setState('error', 'La connexion vidéo a échoué. Le relais est peut-être injoignable en UDP.'); scheduleRetry(); }
    if (pc.connectionState === 'disconnected') { setState('offline', 'Le flux s’est arrêté.'); scheduleRetry(); }
  };
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((r) => {
      if (pc.iceGatheringState === 'complete') return r();
      pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && r());
      setTimeout(r, 1500);
    });
    const res = await fetch(WHEP, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: pc.localDescription.sdp });
    if (res.status === 404) { setState('offline', 'Rien n’est encore diffusé sur ce chemin.'); return scheduleRetry(); }
    if (!res.ok) { setState('error', 'Le relais a répondu ' + res.status + '.'); return scheduleRetry(); }
    const loc = res.headers.get('Location');
    if (loc) session = new URL(loc, WHEP).toString();
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
  } catch (e) {
    setState('error', 'Impossible de joindre le relais.');
    scheduleRetry();
  }
}

async function stats() {
  if (!pc) return;
  const report = await pc.getStats();
  const s = {};
  let inbound = null, pair = null;
  report.forEach((r) => {
    if (r.type === 'inbound-rtp' && r.kind === 'video') inbound = r;
    if (r.type === 'transport' && r.selectedCandidatePairId) pair = report.get(r.selectedCandidatePairId);
    if (!pair && r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r;
  });
  if (inbound) {
    s.width = inbound.frameWidth; s.height = inbound.frameHeight;
    s.fps = inbound.framesPerSecond != null ? Math.round(inbound.framesPerSecond) : undefined;
    s.packetsLost = inbound.packetsLost; s.framesDropped = inbound.framesDropped;
    if (inbound.jitterBufferEmittedCount) s.bufferMs = Math.round(1000 * inbound.jitterBufferDelay / inbound.jitterBufferEmittedCount);
    const codec = inbound.codecId && report.get(inbound.codecId);
    if (codec) s.codec = codec.mimeType.split('/')[1];
    if (last) s.kbps = Math.round(8 * (inbound.bytesReceived - last.bytes) / (inbound.timestamp - last.ts));
    last = { bytes: inbound.bytesReceived, ts: inbound.timestamp };
  }
  if (pair) {
    if (pair.currentRoundTripTime != null) s.rttMs = Math.round(pair.currentRoundTripTime * 1000);
    const remote = report.get(pair.remoteCandidateId);
    if (remote) { s.transport = (remote.protocol || '').toUpperCase(); s.remote = remote.address + ':' + remote.port; }
  }
  post({ type: 'stats', stats: s });
}

window.ward = {
  setMuted(m) { video.muted = m; if (!m) video.play().catch(() => {}); post({ type: 'muted', muted: video.muted }); },
  fullscreen() { if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); else if (video.requestFullscreen) video.requestFullscreen(); },
  reconnect: start,
};
start();
</script>
</body></html>`;
}
