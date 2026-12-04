import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addFriend, Friend, gameClock, getFriends, loadApi, normalizeApi, queueName, removeFriend, saveApi, watchFriend } from '../api';
import { Icon } from '../components/Icon';
import { Badge, Button, LiveTag, Panel } from '../components/ui';
import { c, f, r, t } from '../theme';

// Friends list: who is in game right now, and one tap to watch them.
export default function Friends() {
  const insets = useSafeAreaInsets();
  const [api, setApi] = useState<string | null>(null);
  const [editingApi, setEditingApi] = useState(false);
  const [apiDraft, setApiDraft] = useState('');
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [riotId, setRiotId] = useState('');
  const [adding, setAdding] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [, tick] = useState(0);
  const apiRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const base = apiRef.current;
    if (!base) return;
    try {
      setFriends(await getFriends(base));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    loadApi().then((a) => {
      apiRef.current = a;
      setApi(a);
      setApiDraft(a);
      if (!a) setEditingApi(true);
    });
  }, []);

  // Poll while the screen is visible; the API caches Riot lookups for 30 s.
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const poll = setInterval(refresh, 15_000);
      const clock = setInterval(() => tick((n) => n + 1), 1000);
      return () => {
        clearInterval(poll);
        clearInterval(clock);
      };
    }, [refresh]),
  );

  useEffect(() => {
    void refresh();
  }, [api, refresh]);

  async function applyApi() {
    const a = normalizeApi(apiDraft);
    await saveApi(a);
    apiRef.current = a;
    setApi(a);
    setEditingApi(false);
  }

  async function add() {
    if (!api || !riotId.trim()) return;
    setAdding(true);
    try {
      await addFriend(api, riotId.trim());
      setRiotId('');
      await refresh();
    } catch (e) {
      Alert.alert('Could not add', (e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  async function watch(fr: Friend) {
    if (!api) return;
    setOpening(fr.puuid);
    try {
      await watchFriend(api, fr.puuid);
      router.push('/watch');
    } catch (e) {
      Alert.alert('Could not start the stream', (e as Error).message);
    } finally {
      setOpening(null);
    }
  }

  function remove(fr: Friend) {
    if (!api) return;
    Alert.alert('Remove friend', fr.riotId, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeFriend(api, fr.puuid).then(refresh).catch(() => {}) },
    ]);
  }

  const live = friends?.filter((x) => x.live) ?? [];
  const offline = friends?.filter((x) => !x.live) ?? [];

  return (
    <View style={styles.screen}>
      <View style={[styles.appbar, { marginTop: insets.top }]}>
        <Button variant="ghost" icon="left" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text style={t.h4}>Friends</Text>
        <Button variant="ghost" icon="server" onPress={() => setEditingApi((v) => !v)} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl tintColor={c.t2} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        {editingApi ? (
          <Panel style={{ padding: 14, gap: 10 }}>
            <Text style={t.eye}>API address</Text>
            <Input value={apiDraft} onChangeText={setApiDraft} placeholder="192.168.1.20:3000" keyboardType="url" onSubmitEditing={applyApi} />
            <Button label="Save" onPress={applyApi} disabled={!apiDraft.trim()} />
          </Panel>
        ) : null}

        <View style={styles.addRow}>
          <View style={{ flex: 1 }}>
            <Input value={riotId} onChangeText={setRiotId} placeholder="Name#TAG" onSubmitEditing={add} returnKeyType="done" />
          </View>
          <Button icon="check" size="lg" loading={adding} disabled={!riotId.includes('#')} onPress={add} />
        </View>

        {error ? (
          <View style={styles.error}>
            <Badge tone="err" label="API unreachable" dot />
            <Text style={[t.s, { color: c.t2 }]}>{error}</Text>
          </View>
        ) : null}

        {friends === null && !error ? <ActivityIndicator color={c.t2} style={{ marginTop: 24 }} /> : null}

        {live.length ? (
          <View style={{ gap: 8 }}>
            <Text style={t.eye}>In game · {live.length}</Text>
            {live.map((fr) => (
              <Pressable key={fr.puuid} onPress={() => watch(fr)} onLongPress={() => remove(fr)} style={({ pressed }) => [styles.card, styles.cardLive, pressed && { opacity: 0.85 }]}>
                <Avatar name={fr.riotId} live />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={t.h4} numberOfLines={1}>{fr.riotId.split('#')[0]}</Text>
                  <Text style={[t.xs, { color: c.t3 }]} numberOfLines={1}>
                    {fr.game ? `${queueName(fr.game)} · ${gameClock(fr.game)}` : ''}
                    {fr.sessionId ? ' · already streaming' : ''}
                  </Text>
                </View>
                {opening === fr.puuid ? <ActivityIndicator color={c.t1} /> : <LiveTag />}
              </Pressable>
            ))}
          </View>
        ) : null}

        {offline.length ? (
          <View style={{ gap: 8 }}>
            <Text style={t.eye}>Offline · {offline.length}</Text>
            {offline.map((fr) => (
              <Pressable key={fr.puuid} onLongPress={() => remove(fr)} style={styles.card}>
                <Avatar name={fr.riotId} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.h4, { color: c.t2 }]} numberOfLines={1}>{fr.riotId.split('#')[0]}</Text>
                  <Text style={[t.xs, { color: c.t3 }]} numberOfLines={1}>{fr.error ?? `#${fr.riotId.split('#')[1]} · not in game`}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {friends && !friends.length ? (
          <View style={styles.empty}>
            <Icon name="eye" size={22} color={c.t3} />
            <Text style={[t.s, { color: c.t2, textAlign: 'center' }]}>Add a friend with their Riot ID.{'\n'}When they start a game, tap them to watch it live.</Text>
          </View>
        ) : null}

        {friends?.length ? <Text style={[t.xs, { color: c.t4, textAlign: 'center' }]}>Long press a friend to remove them.</Text> : null}
      </ScrollView>
    </View>
  );
}

function Avatar({ name, live }: { name: string; live?: boolean }) {
  return (
    <View style={[styles.av, live && styles.avLive]}>
      <Text style={{ color: c.t1, fontFamily: f.semibold, fontSize: 13 }}>{name.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
}

function Input(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      autoCapitalize="none"
      autoCorrect={false}
      placeholderTextColor={c.t4}
      selectionColor={c.t1}
      {...props}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  appbar: { height: 52, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 20 },
  addRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { height: 44, paddingHorizontal: 12, borderRadius: r.r2, backgroundColor: c.inset, borderWidth: 1, borderColor: c.line2, color: c.t1, fontFamily: f.regular, fontSize: 16 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: r.r3, backgroundColor: c.s2, borderWidth: 1, borderColor: c.line },
  cardLive: { borderColor: c.line2 },
  av: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.s3, alignItems: 'center', justifyContent: 'center' },
  avLive: { borderWidth: 1.5, borderColor: c.live },
  error: { gap: 8, padding: 14, borderRadius: r.r3, backgroundColor: 'rgba(255,102,112,0.06)', borderWidth: 1, borderColor: 'rgba(255,102,112,0.2)' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
});
