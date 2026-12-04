import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from '../components/Icon';
import { Badge, Button, Panel } from '../components/ui';
import { defaultServer, loadRelay, normalizePath, normalizeServer, probe, saveRelay, whepUrl } from '../relay';
import { c, f, r, t } from '../theme';

// Relay address form, laid out like the mockup's MConnect screen.
export default function Connect() {
  const insets = useSafeAreaInsets();
  const [server, setServer] = useState(defaultServer());
  const [path, setPath] = useState('live');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadRelay().then((saved) => {
      if (!saved) return;
      setServer(saved.server);
      setPath(saved.path);
    });
  }, []);

  const relay = { server: normalizeServer(server), path: normalizePath(path) };
  const valid = relay.server.length > 0 && relay.path.length > 0;

  async function connect() {
    setChecking(true);
    setError(null);
    const res = await probe(relay);
    setChecking(false);
    if (!res.ok) return setError(res.error);
    await saveRelay(relay);
    router.replace('/watch');
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.appbar, { marginTop: insets.top }]}>
        <Button variant="ghost" icon="left" onPress={() => router.back()} />
        <View style={styles.steps}>
          <View style={[styles.step, { backgroundColor: c.t1 }]} />
          <View style={[styles.step, { backgroundColor: c.s4 }]} />
        </View>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 8 }}>
          <Text style={[t.h1, { fontSize: 28, lineHeight: 34 }]}>Connect to a relay</Text>
          <Text style={[t.b, { color: c.t2 }]}>Enter the address of the MediaMTX server the PC is streaming to.</Text>
        </View>

        <Field label="Server" icon="server" value={server} onChangeText={setServer} placeholder="192.168.1.20:8889" keyboardType="url" hint="IP or host of the relay. Port 8889 is added if missing." />
        <Field label="Stream path" icon="link" value={path} onChangeText={setPath} placeholder="live" hint="The path OBS publishes to, e.g. /live/whip → live." />

        <View style={{ gap: 8 }}>
          <Text style={t.eye}>Playback address</Text>
          <Panel style={{ padding: 14 }}>
            <Text style={styles.url} selectable>{valid ? whepUrl(relay) : '—'}</Text>
          </Panel>
        </View>

        {error ? (
          <View style={styles.error}>
            <Badge tone="err" label="Unreachable" dot />
            <Text style={[t.s, { color: c.t2 }]}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button size="xl" full label={checking ? 'Checking the relay' : 'Connect'} loading={checking} disabled={!valid} onPress={connect} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Field({
  label, icon, hint, ...input
}: { label: string; icon: IconName; hint: string } & React.ComponentProps<typeof TextInput>) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={[t.xs, { fontFamily: f.medium, color: c.t2 }]}>{label}</Text>
      <View style={[styles.ifield, focus && { borderColor: c.line3 }]}>
        <Icon name={icon} size={16} color={c.t3} />
        <TextInput
          {...input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.t4}
          selectionColor={c.t1}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={styles.input}
        />
      </View>
      <Text style={[t.xs, { color: c.t3 }]}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  appbar: { height: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  steps: { flexDirection: 'row', gap: 6 },
  step: { width: 18, height: 3, borderRadius: 2 },
  body: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, gap: 22 },
  ifield: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: r.r2, backgroundColor: c.inset, borderWidth: 1, borderColor: c.line2 },
  input: { flex: 1, height: '100%', color: c.t1, fontFamily: f.regular, fontSize: 16 },
  url: { fontFamily: f.mono, fontSize: 12, lineHeight: 18, color: c.t1 },
  error: { gap: 8, padding: 14, borderRadius: r.r3, backgroundColor: 'rgba(255,102,112,0.06)', borderWidth: 1, borderColor: 'rgba(255,102,112,0.2)' },
  footer: { paddingHorizontal: 20, paddingTop: 16, backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line2 },
});
