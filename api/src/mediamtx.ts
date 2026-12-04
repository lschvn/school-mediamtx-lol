// Stream addresses for a session, and a check against the MediaMTX control API
// that something is actually publishing on its path.

export type StreamUrls = {
  path: string;
  // OBS publishes here (WHIP).
  whip: string;
  // Native players (the mobile app) read here (WHEP).
  whep: string;
  // MediaMTX's own browser player: the QR code points here.
  player: string;
  // Debug playback in VLC / ffplay.
  rtsp: string;
};

export function streamUrls(publicUrl: string, sessionId: string): StreamUrls {
  const path = sessionId;
  const host = new URL(publicUrl).hostname;
  return {
    path,
    whip: `${publicUrl}/${path}/whip`,
    whep: `${publicUrl}/${path}/whep`,
    player: `${publicUrl}/${path}`,
    rtsp: `rtsp://${host}:8554/${path}`,
  };
}

export async function pathReady(apiUrl: string, path: string, f: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const res = await f(`${apiUrl}/v3/paths/get/${encodeURIComponent(path)}`, { signal: AbortSignal.timeout(2000) });
    if (res.status === 404) return false;
    if (!res.ok) return null;
    const body = (await res.json()) as { ready?: boolean };
    return Boolean(body.ready);
  } catch {
    // MediaMTX API unreachable: unknown rather than "offline".
    return null;
  }
}
