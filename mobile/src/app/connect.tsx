import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from '../components/Icon';
import { Badge, Button, Ground, well } from '../components/ui';
import { defaultServer, loadRelay, normalizePath, normalizeServer, probe, saveRelay, whepUrl } from '../relay';
import { c, f, r, t } from '../theme';

// Relay address form: two wells and the one main action.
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
    <Ground>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.appbar, { marginTop: insets.top }]}>
        <Button variant="ghost" icon="left" onPress={() => router.back()} />
        <View style={styles.steps}>
          <View style={[styles.step, { backgroundColor: c.brand }]} />
          <View style={[styles.step, { backgroundColor: c.s4 }]} />
        </View>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 8 }}>
          <Text style={t.h1}>Se connecter à un relais</Text>
          <Text style={t.b}>L’adresse du serveur MediaMTX vers lequel le PC diffuse.</Text>
        </View>

        <Field label="Serveur" icon="server" value={server} onChangeText={setServer} placeholder="192.168.1.20:8889" keyboardType="url" hint="IP ou nom du relais. Le port 8889 est ajouté s’il manque." />
        <Field label="Chemin du flux" icon="link" value={path} onChangeText={setPath} placeholder="live" hint="Le chemin où OBS publie, par exemple /live/whip → live." />

        <View style={{ gap: 8 }}>
          <Text style={t.label}>Adresse de lecture</Text>
          <View style={[well, { padding: 14 }]}>
            <Text style={styles.url} selectable>{valid ? whepUrl(relay) : '—'}</Text>
          </View>
        </View>

        {error ? (
          <View style={styles.error}>
            <Badge tone="err" label="Injoignable" dot />
            <Text style={t.s}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button size="xl" full label={checking ? 'Vérification du relais' : 'Se connecter'} loading={checking} disabled={!valid} onPress={connect} />
      </View>
    </KeyboardAvoidingView>
    </Ground>
  );
}

function Field({
  label, icon, hint, ...input
}: { label: string; icon: IconName; hint: string } & React.ComponentProps<typeof TextInput>) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={t.label}>{label}</Text>
      <View style={[styles.ifield, focus && { borderColor: c.brand }]}>
        <Icon name={icon} size={16} color={c.t3} />
        <TextInput
          {...input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.t4}
          selectionColor={c.brand}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={styles.input}
        />
      </View>
      <Text style={t.xs}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  appbar: { height: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  steps: { flexDirection: 'row', gap: 6 },
  step: { width: 18, height: 3, borderRadius: 2 },
  body: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, gap: 22 },
  ifield: { ...well, height: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  input: { flex: 1, height: '100%', color: c.t1, fontFamily: f.regular, fontSize: 16 },
  url: { fontFamily: f.mono, fontSize: 12, lineHeight: 18, color: c.t1 },
  error: { gap: 8, padding: 14, borderRadius: r.md, backgroundColor: c.s1 },
  footer: { paddingHorizontal: 20, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
});
