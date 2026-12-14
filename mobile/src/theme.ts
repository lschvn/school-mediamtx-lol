// Invade design system, nightly green, dark theme (same tokens as api/src/invade.css).
// Green is Invade itself: the one main action, the active place, focus, what is live. Never data.
export const c = {
  // Ink: chrome → ground
  chrome: '#08070d',
  bg: '#0c0b12',
  // Translucent surfaces over the ink: 1 sheet · 2 hover/selected · 3 pressed/strong · 4 rare
  s1: 'rgba(196,188,255,0.055)',
  s2: 'rgba(196,188,255,0.075)',
  s3: 'rgba(196,188,255,0.105)',
  s4: 'rgba(196,188,255,0.15)',
  solid: '#15131e',
  inset: 'rgba(0,0,0,0.28)',
  hi: 'rgba(255,255,255,0.07)', // the lit top edge of sheets and rows
  // Hairlines: 1 dividers · 2 input borders · 3 emphasis
  line: 'rgba(190,180,255,0.075)',
  line2: 'rgba(190,180,255,0.13)',
  line3: 'rgba(190,180,255,0.22)',
  // Text
  t1: '#f3f1fb',
  t2: '#bebad3',
  t3: '#938eae',
  t4: '#605c78',
  // Brand
  brand: '#3cc98a',
  brandHi: '#7fe0b2',
  brandA08: 'rgba(60,201,138,0.08)',
  brandA16: 'rgba(60,201,138,0.16)',
  brandA28: 'rgba(60,201,138,0.28)',
  onBrand: '#04140c',
  gemTop: '#c3f2da',
  gemBottom: '#2fb877',
  // Meaning
  win: '#6c9bff',
  loss: '#f06a82',
  lossA12: 'rgba(240,106,130,0.12)',
  warn: '#ffb547',
  warnA12: 'rgba(255,181,71,0.12)',
};

// The one main action (the gem) and the glass keys.
export const g = {
  primary: ['#4fd496', '#25a96c'] as const,
  key: ['rgba(209,203,255,0.14)', 'rgba(179,172,234,0.065)'] as const,
  keyBase: 'rgba(24,22,38,0.62)',
  keyRim: 'rgba(255,255,255,0.13)',
  float: 'rgba(24,22,36,0.82)',
};

// Radii: 4 tiny · 6 rows, badges · 8 controls · 12 sheets · 16 page, dialogs. No pills.
export const r = { xs: 4, sm: 6, ctl: 8, md: 12, lg: 16 };

export const f = {
  regular: 'SofiaSans_400Regular',
  medium: 'SofiaSans_500Medium',
  semibold: 'SofiaSans_600SemiBold',
  bold: 'SofiaSans_700Bold',
  mono: 'GeistMono_500Medium',
};

// Sentence case everywhere, titles 600–700, never 800+. Numbers tabular.
export const t = {
  h1: { fontFamily: f.bold, fontSize: 28, lineHeight: 32, letterSpacing: -0.7, color: c.t1 },
  h2: { fontFamily: f.bold, fontSize: 22, lineHeight: 26, letterSpacing: -0.5, color: c.t1 },
  h3: { fontFamily: f.semibold, fontSize: 16, lineHeight: 22, color: c.t1 },
  h4: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20, color: c.t1 },
  b: { fontFamily: f.regular, fontSize: 15, lineHeight: 21, color: c.t2 },
  s: { fontFamily: f.regular, fontSize: 14, lineHeight: 19, color: c.t2 },
  xs: { fontFamily: f.medium, fontSize: 12, lineHeight: 16, color: c.t3 },
  label: { fontFamily: f.medium, fontSize: 13, lineHeight: 17, color: c.t3 },
} as const;
