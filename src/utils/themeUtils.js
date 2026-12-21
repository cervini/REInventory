export const DEFAULT_CAMPAIGN_THEME = 'fantasy';

export const CAMPAIGN_THEMES = [
  {
    id: 'fantasy',
    name: 'Classic Fantasy',
    shortName: 'Fantasy',
    subtitle: 'Warm tavern & parchment',
    headingFont: "'Cinzel', serif",
    swatches: ['#211e1b', '#38332e', '#d6c3a5'],
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk / Neon',
    shortName: 'Cyberpunk',
    subtitle: 'Carbon slate, cyan & magenta',
    headingFont: "'Orbitron', sans-serif",
    swatches: ['#0e111d', '#1c2236', '#2ce6f6', '#f454a9'],
  },
  {
    id: 'vampire',
    name: 'Gothic / Vampire',
    shortName: 'Gothic',
    subtitle: 'Obsidian velvet & crimson',
    headingFont: "'Cormorant Garamond', serif",
    swatches: ['#171012', '#2b1e22', '#e85970'],
  },
  {
    id: 'eldritch',
    name: 'Eldritch / 1920s Noir',
    shortName: 'Eldritch',
    subtitle: 'Abyssal teal & antique brass',
    headingFont: "'Libre Baskerville', serif",
    swatches: ['#101c1d', '#1e3031', '#67d1b2', '#d9be72'],
  },
  {
    id: 'wasteland',
    name: 'Wasteland',
    shortName: 'Wasteland',
    subtitle: 'Bunker iron & terminal amber',
    headingFont: "'Share Tech Mono', monospace",
    swatches: ['#1c1915', '#302b24', '#f5a331'],
  },
  {
    id: 'space',
    name: 'Space Opera',
    shortName: 'Space Opera',
    subtitle: 'Deep void & holographic blue',
    headingFont: "'Exo 2', sans-serif",
    swatches: ['#0f1724', '#1d283b', '#52baf7'],
  },
];

export const CAMPAIGN_THEME_IDS = CAMPAIGN_THEMES.map((theme) => theme.id);

export function resolveCampaignThemeId(themeId) {
  if (typeof themeId === 'string' && CAMPAIGN_THEME_IDS.includes(themeId)) {
    return themeId;
  }
  return DEFAULT_CAMPAIGN_THEME;
}

export function getCampaignTheme(themeId) {
  const resolved = resolveCampaignThemeId(themeId);
  return CAMPAIGN_THEMES.find((theme) => theme.id === resolved) || CAMPAIGN_THEMES[0];
}

export function applyCampaignThemeToDocument(themeId) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const resolved = resolveCampaignThemeId(themeId);
  if (resolved === DEFAULT_CAMPAIGN_THEME) {
    delete document.documentElement.dataset.campaignTheme;
  } else {
    document.documentElement.dataset.campaignTheme = resolved;
  }
}
