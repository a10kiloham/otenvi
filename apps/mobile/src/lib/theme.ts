import { useColorScheme } from 'react-native';

export interface Theme {
  bg: string;
  card: string;
  elevated: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  danger: string;
  success: string;
  chip: string;
  chipSelected: string;
  overlay: string;
}

export const palette: { light: Theme; dark: Theme } = {
  light: {
    bg: '#f7f7f8',
    card: '#ffffff',
    elevated: '#eeeef1',
    border: '#dcdce1',
    text: '#111318',
    muted: '#6b7280',
    accent: '#d97706',
    accentText: '#ffffff',
    danger: '#dc2626',
    success: '#16a34a',
    chip: '#eceef2',
    chipSelected: '#fde9c7',
    overlay: 'rgba(0,0,0,0.55)',
  },
  dark: {
    bg: '#0b0d12',
    card: '#161a22',
    elevated: '#1f242e',
    border: '#2b313d',
    text: '#f3f4f6',
    muted: '#9aa3b2',
    accent: '#f59e0b',
    accentText: '#111318',
    danger: '#f87171',
    success: '#4ade80',
    chip: '#232935',
    chipSelected: '#4a3410',
    overlay: 'rgba(0,0,0,0.65)',
  },
};

export function useTheme(): Theme & { dark: boolean } {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  return { ...(dark ? palette.dark : palette.light), dark };
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

export const kindIcon: Record<string, string> = {
  building: 'business-outline',
  workspace: 'construct-outline',
  vehicle: 'car-outline',
  room: 'home-outline',
  shelf: 'reorder-four-outline',
  rack: 'grid-outline',
  cabinet: 'file-tray-stacked-outline',
  drawer: 'albums-outline',
  crate: 'cube-outline',
  box: 'cube-outline',
  bin: 'archive-outline',
  bag: 'bag-handle-outline',
  tray: 'tablet-landscape-outline',
  compartment: 'apps-outline',
  reel: 'disc-outline',
  binder: 'book-outline',
};

export function iconForKind(kind: string | null | undefined): string {
  return (kind && kindIcon[kind]) || 'cube-outline';
}
