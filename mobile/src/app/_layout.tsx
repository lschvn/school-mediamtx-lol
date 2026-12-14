import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
import { SofiaSans_400Regular, SofiaSans_500Medium, SofiaSans_600SemiBold, SofiaSans_700Bold } from '@expo-google-fonts/sofia-sans';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { c } from '../theme';

export default function RootLayout() {
  const [loaded] = useFonts({ SofiaSans_400Regular, SofiaSans_500Medium, SofiaSans_600SemiBold, SofiaSans_700Bold, GeistMono_500Medium });
  if (!loaded) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'fade' }}>
        <Stack.Screen name="watch" options={{ animation: 'fade_from_bottom' }} />
      </Stack>
    </>
  );
}
