import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Logo, Rift } from '../components/ui';
import { loadRelay, Relay } from '../relay';
import { c, f, t } from '../theme';

// Welcome, after the mockup's MWelcome screen.
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const [last, setLast] = useState<Relay | null>(null);

  useFocusEffect(useCallback(() => { loadRelay().then(setLast); }, []));

  return (
    <View style={styles.screen}>
      <Rift opacity={0.55} scale={1.6} />
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={['rgba(6,6,8,0.35)', 'rgba(6,6,8,0.1)', 'rgba(6,6,8,0.94)', '#060608']}
        locations={[0, 0.35, 0.68, 1]}
      />

      <View style={{ paddingTop: insets.top }}>
        <View style={styles.top}>
          <Logo size={15} />
        </View>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 24 }]}>
        <View style={{ gap: 12 }}>
          <Text style={styles.title}>League of Legends,{'\n'}live.</Text>
          <Text style={[t.b, { color: c.t2 }]}>Watch a game streamed from a PC, in real time, from your phone.</Text>
        </View>
        <View style={{ gap: 10 }}>
          {last ? (
            <>
              <Button size="xl" full icon="zap" label={`Watch /${last.path}`} onPress={() => router.push('/watch')} />
              <Button size="xl" full variant="sec" icon="server" label="Connect to another relay" onPress={() => router.push('/connect')} />
            </>
          ) : (
            <Button size="xl" full icon="server" label="Connect to a relay" onPress={() => router.push('/connect')} />
          )}
        </View>
        <Text style={[t.xs, { color: c.t4, textAlign: 'center' }]}>
          {last ? `Last relay: ${last.server.replace(/^https?:\/\//, '')}\n` : ''}Ward isn’t endorsed by Riot Games.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#060608' },
  top: { height: 52, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 24, right: 24, bottom: 0, gap: 28 },
  title: { fontFamily: f.semibold, fontSize: 40, lineHeight: 42, letterSpacing: -1.6, color: c.t1 },
});
