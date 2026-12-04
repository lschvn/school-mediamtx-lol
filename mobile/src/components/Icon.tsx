import Svg, { Circle, Path, Rect } from 'react-native-svg';

// Icons from the Ward icon set: 24px grid, 1.8 stroke, drawn in currentColor.
const strokes = {
  left: <Path d="m15 6-6 6 6 6" />,
  down: <Path d="m6 9 6 6 6-6" />,
  max: <Path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />,
  signal: <Path d="M3 20v-2M8 20v-6M13 20v-10M18 20V5" />,
  zap: <Path d="M13 2 3 14h9l-1 8 10-12h-9z" />,
  vol: <Path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />,
  mute: <Path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6" />,
  link: <Path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />,
  wifi: <Path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />,
  refresh: <Path d="M21 12a9 9 0 0 1-15.3 6.4L3 16M3 12a9 9 0 0 1 15.3-6.4L21 8M21 3v5h-5M3 21v-5h5" />,
  alert: <Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  check: <Path d="M20 6 9 17l-5-5" />,
  server: (
    <>
      <Rect x="3" y="3" width="18" height="8" rx="2" />
      <Rect x="3" y="13" width="18" height="8" rx="2" />
      <Path d="M7 7h.01M7 17h.01" />
    </>
  ),
  eye: (
    <>
      <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <Circle cx="12" cy="12" r="3" />
    </>
  ),
};

export type IconName = keyof typeof strokes;

export function Icon({ name, size = 16, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      {strokes[name]}
    </Svg>
  );
}

// The Ward mark (a ward totem), filled.
export function Mark({ size = 20, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path fillRule="evenodd" d="M12 1 18.5 9.5 16.57 13.5H7.43L5.5 9.5ZM8.4 8.6Q12 5.6 15.6 8.6 12 11.6 8.4 8.6Z" />
      <Circle cx="12" cy="8.6" r="1.4" />
      <Path d="M8.15 15h7.7L12 23Z" />
    </Svg>
  );
}
