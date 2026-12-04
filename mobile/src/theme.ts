// Tokens from the Ward design system (design/project/ward.css, dark theme).
export const c = {
  bg: '#0A0A0C',
  chrome: '#08080A',
  s1: '#111114',
  s2: '#17171B',
  s3: '#1E1E23',
  s4: '#28282E',
  inset: '#060608',
  line: 'rgba(255,255,255,0.07)',
  line2: 'rgba(255,255,255,0.11)',
  line3: 'rgba(255,255,255,0.2)',
  t1: '#F4F4F5',
  t2: '#B8B8C0',
  t3: '#8B8B95',
  t4: '#5E5E68',
  inv: '#0A0A0C',
  live: '#FF3B30',
  blue: '#5B9BFF',
  red: '#FF6670',
  gold: '#E8B65A',
  ok: '#3DD68C',
  warn: '#F5B544',
};

export const r = { r1: 4, r2: 6, r3: 10, r4: 14 };

export const f = {
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  mono: 'GeistMono_500Medium',
  monoBold: 'GeistMono_600SemiBold',
};

export const t = {
  h1: { fontFamily: f.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.9, color: c.t1 },
  h2: { fontFamily: f.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.44, color: c.t1 },
  h3: { fontFamily: f.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -0.19, color: c.t1 },
  h4: { fontFamily: f.semibold, fontSize: 14, lineHeight: 20, color: c.t1 },
  b: { fontFamily: f.regular, fontSize: 14, lineHeight: 20, color: c.t1 },
  s: { fontFamily: f.regular, fontSize: 13, lineHeight: 18, color: c.t1 },
  xs: { fontFamily: f.regular, fontSize: 12, lineHeight: 16, color: c.t1 },
  eye: { fontFamily: f.mono, fontSize: 11, lineHeight: 14, letterSpacing: 0.9, textTransform: 'uppercase', color: c.t3 },
} as const;
