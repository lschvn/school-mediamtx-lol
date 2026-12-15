// Minimal obs-websocket v5 client (OBS 28+: Tools > WebSocket Server Settings).
// Uses Node's built-in WebSocket, no dependency.

import { createHash, randomUUID } from 'node:crypto';

type Pending = { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void };

export class Obs {
  private ws: WebSocket | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly url: string;
  private readonly password: string;

  constructor(url: string, password: string) {
    this.url = url;
    this.password = password;
  }

  async connect() {
    if (this.ws?.readyState === WebSocket.OPEN) return;
    const ws = new WebSocket(this.url, 'obswebsocket.json');
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error(`OBS injoignable sur ${this.url} : OBS est-il ouvert avec le serveur WebSocket activé ?`));
      ws.addEventListener('error', fail, { once: true });
      ws.addEventListener('close', fail, { once: true });
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data)) as { op: number; d: Record<string, any> };
        if (msg.op === 0) {
          // Hello -> Identify, with the challenge/salt auth when a password is set.
          const auth = msg.d.authentication as { challenge: string; salt: string } | undefined;
          const d: Record<string, unknown> = { rpcVersion: 1, eventSubscriptions: 0 };
          if (auth) {
            if (!this.password) return reject(new Error('OBS asks for a WebSocket password: set OBS_WS_PASSWORD'));
            const secret = createHash('sha256').update(this.password + auth.salt).digest('base64');
            d.authentication = createHash('sha256').update(secret + auth.challenge).digest('base64');
          }
          ws.send(JSON.stringify({ op: 1, d }));
        } else if (msg.op === 2) {
          ws.removeEventListener('error', fail);
          ws.removeEventListener('close', fail);
          resolve();
        } else if (msg.op === 7) {
          const p = this.pending.get(msg.d.requestId);
          if (!p) return;
          this.pending.delete(msg.d.requestId);
          if (msg.d.requestStatus?.result) p.resolve(msg.d.responseData ?? {});
          else p.reject(new Error(`OBS ${msg.d.requestType}: ${msg.d.requestStatus?.comment ?? msg.d.requestStatus?.code}`));
        }
      });
    });
    ws.addEventListener('close', () => {
      this.ws = null;
      for (const p of this.pending.values()) p.reject(new Error('OBS connection closed'));
      this.pending.clear();
    });
    this.ws = ws;
  }

  async call<T = Record<string, unknown>>(requestType: string, requestData?: Record<string, unknown>): Promise<T> {
    await this.connect();
    const requestId = randomUUID();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(requestId, { resolve: resolve as Pending['resolve'], reject });
      this.ws!.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => {
        if (this.pending.delete(requestId)) reject(new Error(`OBS ${requestType}: timeout`));
      }, 10_000);
    });
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }
}

export type VideoProfile = { width: number; height: number; fps: number; kbps: number };

export const SCENE = 'LoL Watch';
const SOURCE = 'LoL Watch - jeu';
const AUDIO = 'LoL Watch - son du jeu';
const GAME_WINDOW = 'League of Legends (TM) Client:RiotWindowClass:League of Legends.exe';
// OBS's global audio sources (desktop sound, microphone): muted so only the game is heard.
const GLOBAL_AUDIO = ['wasapi_output_capture', 'wasapi_input_capture', 'coreaudio_output_capture', 'coreaudio_input_capture', 'pulse_output_capture', 'pulse_input_capture'];

// Game sound only: an application audio source on the game process, every other audio source muted.
export async function prepareAudio(obs: Obs) {
  const { inputs } = await obs.call<{ inputs: { inputName: string; inputKind: string }[] }>('GetInputList');
  if (!inputs.some((i) => i.inputName === AUDIO)) {
    const win = process.platform === 'win32';
    await obs.call('CreateInput', {
      sceneName: SCENE,
      inputName: AUDIO,
      // Windows: Application Audio Capture, matched on the executable (priority 2). macOS: ScreenCaptureKit audio of the app.
      inputKind: win ? 'wasapi_process_output_capture' : 'sck_audio_capture',
      inputSettings: win ? { window: GAME_WINDOW, priority: 2 } : { type: 1, application: 'com.riotgames.LeagueofLegends.GameClient' },
    });
  }
  await obs.call('SetInputMute', { inputName: AUDIO, inputMuted: false });
  for (const i of inputs) {
    if (i.inputName !== AUDIO && GLOBAL_AUDIO.includes(i.inputKind)) await obs.call('SetInputMute', { inputName: i.inputName, inputMuted: true });
  }
  // The game capture's own audio option stays off: the sound would be doubled.
}

// Creates (once) a scene that captures only the game window, and fixes resolution, frame rate and bitrate.
export async function prepareScene(obs: Obs, video: VideoProfile) {
  const { scenes } = await obs.call<{ scenes: { sceneName: string }[] }>('GetSceneList');
  if (!scenes.some((s) => s.sceneName === SCENE)) await obs.call('CreateScene', { sceneName: SCENE });

  const { inputs } = await obs.call<{ inputs: { inputName: string }[] }>('GetInputList');
  if (!inputs.some((i) => i.inputName === SOURCE)) {
    const win = process.platform === 'win32';
    await obs.call('CreateInput', {
      sceneName: SCENE,
      inputName: SOURCE,
      inputKind: win ? 'game_capture' : 'screen_capture',
      inputSettings: win
        ? { capture_mode: 'window', window: GAME_WINDOW, capture_cursor: false }
        : // macOS ScreenCaptureKit source: type 2 = application capture (1 = window, which needs a window number).
          { type: 2, application: 'com.riotgames.LeagueofLegends.GameClient', show_cursor: false },
    });
  }
  await obs.call('SetCurrentProgramScene', { sceneName: SCENE });
  await prepareAudio(obs);

  // Output resolution can't change while streaming.
  const { outputActive } = await obs.call<{ outputActive: boolean }>('GetStreamStatus');
  if (!outputActive) {
    await obs.call('SetVideoSettings', {
      baseWidth: 1920,
      baseHeight: 1080,
      outputWidth: video.width,
      outputHeight: video.height,
      fpsNumerator: video.fps,
      fpsDenominator: 1,
    });
  }
  // Simple output mode bitrate (Settings > Output > Output Mode: Simple).
  await obs.call('SetProfileParameter', { parameterCategory: 'SimpleOutput', parameterName: 'VBitrate', parameterValue: String(video.kbps) });
  // Fit the game capture to the canvas.
  const { sceneItemId } = await obs.call<{ sceneItemId: number }>('GetSceneItemId', { sceneName: SCENE, sourceName: SOURCE });
  await obs.call('SetSceneItemTransform', {
    sceneName: SCENE,
    sceneItemId,
    sceneItemTransform: { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1920, boundsHeight: 1080, positionX: 0, positionY: 0 },
  });
}

// Points OBS at the session's WHIP address and starts streaming.
export async function startWhip(obs: Obs, whipUrl: string) {
  const { outputActive } = await obs.call<{ outputActive: boolean }>('GetStreamStatus');
  if (outputActive) {
    await obs.call('StopStream');
    await waitFor(async () => !(await obs.call<{ outputActive: boolean }>('GetStreamStatus')).outputActive, 10_000);
  }
  await obs.call('SetStreamServiceSettings', {
    streamServiceType: 'whip_custom',
    streamServiceSettings: { server: whipUrl, bearer_token: '' },
  });
  // On a fresh OBS profile the first StartStream can be accepted but silently ignored: retry once.
  let ok = false;
  for (let attempt = 0; attempt < 2 && !ok; attempt++) {
    await obs.call('StartStream');
    ok = await waitFor(async () => (await obs.call<{ outputActive: boolean }>('GetStreamStatus')).outputActive, 8_000);
  }
  if (!ok) throw new Error('OBS n’a pas démarré la diffusion (vérifier l’adresse WHIP et que MediaMTX est joignable)');
}

export async function stopStream(obs: Obs) {
  try {
    const { outputActive } = await obs.call<{ outputActive: boolean }>('GetStreamStatus');
    if (outputActive) await obs.call('StopStream');
  } catch {
    // OBS closed: nothing to stop.
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
