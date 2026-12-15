import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addFriend, Friend, gameClock, getFriends, loadApi, normalizeApi, queueName, removeFriend, saveApi, watchFriend } from '../api';
import { Icon } from '../components/Icon';
import { Badge, Button, Ground, LiveTag, Panel, well } from '../components/ui';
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
      Alert.alert('Ajout impossible', (e as Error).message);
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
      Alert.alert('Diffusion impossible', (e as Error).message);
    } finally {
      setOpening(null);
    }
  }

  function remove(fr: Friend) {
    if (!api) return;
    Alert.alert('Retirer cet ami', fr.riotId, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: () => removeFriend(api, fr.puuid).then(refresh).catch(() => {}) },
    ]);
  }

  const live = friends?.filter((x) => x.live) ?? [];
  const offline = friends?.filter((x) => !x.live) ?? [];

  return (
    <Ground>
      <View style={[styles.appbar, { marginTop: insets.top }]}>
        <Button variant="ghost" icon="left" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text style={t.h4}>Amis</Text>
        <Button variant="ghost" icon="server" onPress={() => setEditingApi((v) => !v)} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl tintColor={c.brand} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        {editingApi ? (
          <Panel style={{ padding: 14, gap: 10 }}>
            <Text style={t.label}>Adresse de l’API</Text>
            <Input value={apiDraft} onChangeText={setApiDraft} placeholder="192.168.1.20:3000" keyboardType="url" onSubmitEditing={applyApi} />
            <Button variant="sec" label="Enregistrer" onPress={applyApi} disabled={!apiDraft.trim()} />
          </Panel>
        ) : null}

        <View style={styles.addRow}>
          <View style={{ flex: 1 }}>
            <Input value={riotId} onChangeText={setRiotId} placeholder="Pseudo#TAG" onSubmitEditing={add} returnKeyType="done" />
          </View>
          <Button icon="check" size="lg" loading={adding} disabled={!riotId.includes('#')} onPress={add} />
        </View>

        {error ? (
          <View style={styles.error}>
            <Badge tone="err" label="API injoignable" dot />
            <Text style={t.s}>{error}</Text>
          </View>
        ) : null}

        {friends === null && !error ? <ActivityIndicator color={c.brand} style={{ marginTop: 24 }} /> : null}

        {live.length ? (
          <View style={{ gap: 8 }}>
            <Text style={t.label}>En partie · {live.length}</Text>
            {live.map((fr) => (
              <Pressable key={fr.puuid} onPress={() => watch(fr)} onLongPress={() => remove(fr)} style={({ pressed }) => [styles.card, styles.cardLive, pressed && styles.cardPressed]}>
                <Avatar name={fr.riotId} live />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={t.h4} numberOfLines={1}>{fr.riotId.split('#')[0]}</Text>
                  <Text style={t.xs} numberOfLines={1}>
                    {fr.game ? `${queueName(fr.game)} · ${gameClock(fr.game)}` : ''}
                    {fr.sessionId ? ' · déjà diffusée' : ''}
                  </Text>
                </View>
                {opening === fr.puuid ? <ActivityIndicator color={c.brand} /> : <LiveTag />}
              </Pressable>
            ))}
          </View>
        ) : null}

        {offline.length ? (
          <View style={{ gap: 8 }}>
            <Text style={t.label}>Pas en partie · {offline.length}</Text>
            {offline.map((fr) => (
              <Pressable key={fr.puuid} onLongPress={() => remove(fr)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
                <Avatar name={fr.riotId} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[t.h4, { color: c.t2 }]} numberOfLines={1}>{fr.riotId.split('#')[0]}</Text>
                  <Text style={t.xs} numberOfLines={1}>{fr.error ?? `#${fr.riotId.split('#')[1]} · pas en partie`}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {friends && !friends.length ? (
          <View style={styles.empty}>
            <Icon name="eye" size={22} color={c.t3} />
            <Text style={[t.s, { textAlign: 'center' }]}>Ajoute un ami avec son Riot ID.{'\n'}Quand il lance une partie, touche-le pour la regarder.</Text>
          </View>
        ) : null}

        {friends?.length ? <Text style={[t.xs, { color: c.t4, textAlign: 'center' }]}>Appui long sur un ami pour le retirer.</Text> : null}
      </ScrollView>
    </Ground>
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
      selectionColor={c.brand}
      {...props}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  appbar: { height: 52, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  body: { paddingHorizontal: 16, paddingTop: 8, gap: 24 },
  addRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { ...well, height: 44, paddingHorizontal: 12, color: c.t1, fontFamily: f.regular, fontSize: 16 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10, borderRadius: r.sm, backgroundColor: c.s1, borderTopWidth: 1, borderTopColor: c.hi },
  cardLive: { backgroundColor: c.brandA08 },
  cardPressed: { backgroundColor: c.s3, transform: [{ scale: 0.985 }] },
  av: { width: 40, height: 40, borderRadius: r.sm, backgroundColor: c.solid, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' },
  avLive: { borderColor: c.brand },
  error: { gap: 8, padding: 14, borderRadius: r.md, backgroundColor: c.s1 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
});
