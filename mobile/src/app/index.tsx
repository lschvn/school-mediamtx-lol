import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Ground, Logo } from '../components/ui';
import { loadRelay, Relay } from '../relay';
import { c, f, t } from '../theme';

// Welcome: the ground, the name, one main action.
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const [last, setLast] = useState<Relay | null>(null);

  useFocusEffect(useCallback(() => { loadRelay().then(setLast); }, []));

  return (
    <Ground>
      <View style={[styles.top, { marginTop: insets.top }]}>
        <Logo size={18} />
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 24 }]}>
        <View style={{ gap: 12 }}>
          <Text style={styles.title}>Regarde la partie{'\n'}de tes amis</Text>
          <Text style={t.b}>Un ami est en partie ? Regarde-la en direct sur ton téléphone.</Text>
        </View>
        <View style={{ gap: 10 }}>
          <Button size="xl" full icon="eye" label="Voir mes amis" onPress={() => router.push('/friends')} />
          {last ? (
            <Button size="xl" full variant="sec" icon="zap" label={`Reprendre /${last.path}`} onPress={() => router.push('/watch')} />
          ) : null}
          <Button size="lg" full variant="ghost" icon="server" label="Se connecter à un relais" onPress={() => router.push('/connect')} />
        </View>
        <Text style={[t.xs, { color: c.t4, textAlign: 'center' }]}>
          {last ? `Dernier relais : ${last.server.replace(/^https?:\/\//, '')}\n` : ''}LoL Watch n’est pas approuvé par Riot Games.
        </Text>
      </View>
    </Ground>
  );
}

const styles = StyleSheet.create({
  top: { height: 56, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 24, right: 24, bottom: 0, gap: 28 },
  title: { fontFamily: f.bold, fontSize: 36, lineHeight: 40, letterSpacing: -1, color: c.t1 },
});
