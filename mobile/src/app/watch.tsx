import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, WebViewMessageEvent } from 'react-native-webview';
import { Icon } from '../components/Icon';
import { Badge, Button, Hr, LiveTag, Panel, Rift, Row, Tag } from '../components/ui';
import { PlayerMessage, PlayerState, PlayerStats, whepPlayerHtml } from '../player/whepPlayer';
import { loadRelay, Relay, whepUrl } from '../relay';
import { c, f, r, t } from '../theme';

// The library's default generic (`WebViewProps & undefined`) collapses to never
// under TypeScript 6, so pin it to an empty extra-props object.
const WebView = RNWebView<object>;
type WebView = InstanceType<typeof WebView>;

const stateBadge: Record<PlayerState, { label: string; tone: 'ok' | 'warn' | 'err' | 'neutral' }> = {
  connecting: { label: 'Connecting', tone: 'neutral' },
  playing: { label: 'Live', tone: 'ok' },
  offline: { label: 'Offline', tone: 'warn' },
  error: { label: 'Error', tone: 'err' },
};

// Player, after the mockup's MWatch screen. Stats are read from the WebRTC session.
export default function Watch() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const web = useRef<WebView>(null);
  const [relay, setRelay] = useState<Relay | null>(null);
  const [state, setState] = useState<PlayerState>('connecting');
  const [detail, setDetail] = useState<string | undefined>();
  const [stats, setStats] = useState<PlayerStats>({});
  const [muted, setMuted] = useState(false);
  const [tab, setTab] = useState<'stream' | 'connection'>('stream');

  useEffect(() => {
    loadRelay().then((saved) => (saved ? setRelay(saved) : router.replace('/connect')));
  }, []);

  const html = useMemo(() => (relay ? whepPlayerHtml(whepUrl(relay)) : ''), [relay]);

  function onMessage(e: WebViewMessageEvent) {
    const m = JSON.parse(e.nativeEvent.data) as PlayerMessage;
    if (m.type === 'state') {
      setState(m.state);
      setDetail(m.detail);
      if (m.state !== 'playing') setStats({});
    }
    if (m.type === 'stats') setStats(m.stats);
    if (m.type === 'muted') setMuted(m.muted);
  }

  const run = (js: string) => web.current?.injectJavaScript(`${js};true;`);
  const playing = state === 'playing';
  const host = relay?.server.replace(/^https?:\/\//, '') ?? '';
  const badge = stateBadge[state];

  return (
    <View style={styles.screen}>
      <View style={{ height: insets.top, backgroundColor: '#000' }} />
      <View style={[styles.player, { width, height: (width * 9) / 16 }]}>
        {relay ? (
          <WebView
            ref={web}
            source={{ html, baseUrl: relay.server }}
            originWhitelist={['*']}
            onMessage={onMessage}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsFullscreenVideo
            scrollEnabled={false}
            style={styles.web}
          />
        ) : null}

        {!playing ? (
          <View style={styles.overlay}>
            <Rift opacity={0.5} scale={2.6} />
            <View style={styles.dim} />
            <View style={styles.center}>
              {state === 'connecting' ? (
                <Text style={[t.s, { color: c.t2 }]}>Connecting to /{relay?.path}…</Text>
              ) : (
                <>
                  <Icon name={state === 'error' ? 'alert' : 'signal'} size={20} color={c.t2} />
                  <Text style={[t.s, { color: c.t1, textAlign: 'center' }]}>{detail}</Text>
                  <Text style={[t.xs, { color: c.t3 }]}>Retrying every 3 seconds</Text>
                </>
              )}
            </View>
          </View>
        ) : null}

        <View style={styles.topbar} pointerEvents="box-none">
          <Button variant="ghost" icon="down" color={c.t1} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <Button variant="ghost" icon="refresh" color={c.t1} onPress={() => run('window.ward.reconnect()')} />
        </View>

        {playing ? (
          <>
            <View style={styles.bottomLeft} pointerEvents="none">
              <LiveTag />
              {stats.height ? <Tag mono>{`${stats.height}p${stats.fps ?? ''}`}</Tag> : null}
              {stats.bufferMs != null ? <Tag icon="zap" mono>{`${stats.bufferMs} ms`}</Tag> : null}
            </View>
            <View style={styles.bottomRight}>
              <Button variant="ghost" icon={muted ? 'mute' : 'vol'} color={c.t1} onPress={() => run(`window.ward.setMuted(${!muted})`)} />
              <Button variant="ghost" icon="max" color={c.t1} onPress={() => run('window.ward.fullscreen()')} />
            </View>
            <View style={styles.progress} />
          </>
        ) : null}
      </View>

      <View style={styles.meta}>
        <View style={[styles.av, playing && styles.avLive]}>
          <Text style={{ color: c.t1, fontFamily: f.semibold, fontSize: 13 }}>{(relay?.path ?? '').slice(0, 2).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={t.h4} numberOfLines={1}>/{relay?.path}</Text>
          <Text style={[t.xs, { color: c.t3 }]} numberOfLines={1}>{host}</Text>
        </View>
        <Badge label={badge.label} tone={badge.tone} dot />
      </View>

      <View style={styles.tabs}>
        {(['stream', 'connection'] as const).map((id) => (
          <Pressable key={id} onPress={() => setTab(id)} style={[styles.tab, tab === id && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
            <Text style={{ fontFamily: f.medium, fontSize: 14, color: tab === id ? c.t1 : c.t3 }}>{id === 'stream' ? 'Stream' : 'Connection'}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
        {tab === 'stream' ? (
          <>
            <View style={styles.kpis}>
              <Kpi label="Res" value={stats.width ? `${stats.height}p` : '—'} />
              <Kpi label="FPS" value={stats.fps != null ? String(stats.fps) : '—'} />
              <Kpi label="Mbps" value={stats.kbps != null ? (stats.kbps / 1000).toFixed(1) : '—'} />
              <Kpi label="Codec" value={stats.codec ?? '—'} />
            </View>
            <Panel>
              <Row label="Resolution" value={stats.width ? `${stats.width} × ${stats.height}` : '—'} mono />
              <Hr />
              <Row label="Jitter buffer" value={stats.bufferMs != null ? `${stats.bufferMs} ms` : '—'} mono />
              <Hr />
              <Row label="Packets lost" value={stats.packetsLost != null ? String(stats.packetsLost) : '—'} mono valueColor={stats.packetsLost ? c.warn : undefined} />
              <Hr />
              <Row label="Frames dropped" value={stats.framesDropped != null ? String(stats.framesDropped) : '—'} mono />
            </Panel>
          </>
        ) : (
          <Panel>
            <Row icon="wifi" label="State" value={badge.label} valueColor={badge.tone === 'ok' ? c.ok : undefined} />
            <Hr inset={42} />
            <Row icon="signal" label="Transport" value={stats.transport ?? '—'} mono />
            <Hr inset={42} />
            <Row icon="server" label="Media from" value={stats.remote ?? '—'} mono />
            <Hr inset={42} />
            <Row icon="zap" label="Round trip" value={stats.rttMs != null ? `${stats.rttMs} ms` : '—'} mono />
            <Hr inset={42} />
            <Row icon="link" label="WHEP" value={relay ? whepUrl(relay).replace(/^https?:\/\//, '') : '—'} mono />
          </Panel>
        )}
        <Button variant="line" size="lg" full icon="server" label="Change relay" onPress={() => router.push('/connect')} />
      </ScrollView>
    </View>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.kpi}>
      <Text style={[t.eye, { fontSize: 10 }]}>{label}</Text>
      <Text style={[t.h4, { fontVariant: ['tabular-nums'] }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  player: { backgroundColor: '#000', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#0B0E0F' },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 32 },
  topbar: { position: 'absolute', top: 6, left: 6, right: 6, flexDirection: 'row', justifyContent: 'space-between' },
  bottomLeft: { position: 'absolute', left: 12, bottom: 12, flexDirection: 'row', gap: 6 },
  bottomRight: { position: 'absolute', right: 6, bottom: 4, flexDirection: 'row' },
  progress: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: c.live },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  av: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.s3, alignItems: 'center', justifyContent: 'center' },
  avLive: { borderWidth: 1.5, borderColor: c.live },
  tabs: { flexDirection: 'row', gap: 22, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line2 },
  tab: { height: 42, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: c.t1 },
  body: { padding: 16, gap: 18 },
  kpis: { flexDirection: 'row', gap: 8 },
  kpi: { flex: 1, gap: 6, padding: 10, borderRadius: r.r2, backgroundColor: c.inset, borderWidth: 1, borderColor: c.line },
});
