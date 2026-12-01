/**
 * NestMate / SwiftletCare Mobile Design Tokens
 * Mirrored from Web Frontend (frontend/src/styles/tokens.css)
 */
export const Colors = {
  // Brand Navy
  navy950: '#0b2138',
  navy900: '#102e4a',
  navy800: '#14283d',
  navy700: '#183c5c',
  navy600: '#234c72',
  navyDarkLogin: '#061b44',

  // Brand Gold
  gold700: '#a96f16',
  gold600: '#bd7b19',
  gold500: '#d5a43a',
  gold400: '#e7bd72',
  gold300: '#f0ce8e',
  gold100: '#f6ead1',
  gold50: '#fffaf0',

  // Warm Cream Surfaces
  appBg: '#f8f4eb',
  cream300: '#eddcc2',
  cream200: '#f4e8d3',
  cream100: '#faf7ef',
  cream50: '#fbf8f1',
  surface: '#ffffff',
  surfaceSoft: '#fbfaf7',

  // Semantic Primary/Secondary Aliases
  primary: '#102e4a',
  primaryLight: '#234c72',
  primaryDark: '#0b2138',
  secondary: '#d5a43a',
  accent: '#bd7b19',

  // Semantic Status
  success: '#359467',
  successSoft: '#eaf5ee',
  successStrong: '#236848',

  warning: '#d08c29',
  warningSoft: '#fff4df',
  warningStrong: '#945f15',

  danger: '#c85b52',
  dangerSoft: '#fdeaea',
  dangerStrong: '#8c3b34',

  info: '#547f9d',
  infoSoft: '#edf2f5',

  offline: '#8c98a4',
  offlineSoft: '#eef2f5',

  // Neutral Grays
  white: '#ffffff',
  black: '#102e4a',
  gray50: '#fbfaf7',
  gray100: '#f4f0e8',
  gray200: '#e8e1d5',
  gray300: '#d6cdc0',
  gray400: '#8c98a4',
  gray500: '#758696',
  gray600: '#536779',
  gray700: '#234c72',
  gray800: '#102e4a',

  // Common UI Aliases
  background: '#f8f4eb',
  card: '#ffffff',
  border: '#e8e1d5',
  borderCool: '#dfe5e8',
  borderGold: 'rgba(213, 164, 58, 0.35)',
  text: '#102e4a',
  textSecondary: '#536779',
  textMuted: '#758696',
  textSubtle: '#8c98a4',
}

export const RoleColors = {
  FARM_OWNER: Colors.navy900,
  TECHNICIAN: Colors.navy800,
  ADMIN: Colors.navy950,
}

export const RoleLabels = {
  FARM_OWNER: 'Chủ trại',
  TECHNICIAN: 'Kỹ thuật viên',
  ADMIN: 'Quản trị viên',
}

export default Colors
