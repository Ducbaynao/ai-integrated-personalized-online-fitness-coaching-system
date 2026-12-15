export const colors = {
  // Mechanical weight dial from GymStar prototype 3.10 (decoration, not alert semantics).
  weightDial: { border: '#dfd9e5', top: '#e5e0e9', highlight: '#f9f7fb', base: '#ece7f1', tick: '#b8adbf', major: '#8e8099', number: '#897b95', needle: '#d3768a', needleTip: '#cf6c82' },
  chat: { received: '#F4EFFC', receivedBorder: '#E7DCF2', avatar: '#E9DFF9' },
  coachRing: { blue: '#3184F5', sky: '#508EF7', soft: '#6692FA', mist: '#94A2F8', lavender: '#A9AAF1' },
  brand: {
    50: '#F4F1FF',
    100: '#E9E0FF',
    300: '#B9A1FF',
    500: '#7055DB',
    600: '#7055DB',
    700: '#6043CD',
  },
  neutral: {
    0: '#FFFFFF',
    50: '#FAF9FD',
    100: '#F0F2F7',
    200: '#EEEDF3',
    300: '#CBD1DC',
    500: '#777488',
    600: '#8E95A5',
    700: '#3B4252',
    800: '#2D323F',
    850: '#1C1F26',
    900: '#25223A',
    950: '#12141A',
  },
  success: { 100: '#DDF7EA', 600: '#159A61' },
  warning: { 100: '#FFF3D6', 600: '#D88800' },
  danger: { 100: '#FFE2E3', 600: '#D9434E', 700: '#B82E38' },
  // GymStar 3.10 dashboard accents; these are not success/warning statuses.
  personalCalendar: {
    past: '#E3E4E9', pastText: '#5C606D',
    pastPlan: '#E7DDDF', pastPlanBorder: '#CEBFC3', pastPlanText: '#80565E',
    plannedBorder: '#F59AA5',
  },
  dashboard: {
    weight: '#2F9F96', weightSoft: '#EFFAF6', weightBorder: '#DAEEE6',
    energy: '#EAA361', energyText: '#9C622D', energySoft: '#FFF4E6', energyBorder: '#F1E0CB',
    timeline: '#F4EFFC', timelineBorder: '#E5DAF4', planned: '#CE3345', plannedSoft: '#FFF0F1',
    gradientMid: '#AA94EB', gradientEnd: '#E5DCF8',
    gradientTop: '#7657DD', unread: '#B9254A', trendWeight: '#159C91', trendEnergy: '#EF8A3C',
    trendText: '#66647A', bellSurface: '#FFFFFF22', arc: '#FFFFFF12',
  },
} as const;

export interface SemanticColorScheme {
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly primary: string;
  readonly primaryPressed: string;
  readonly brandSoft: string;
  readonly aiSurface: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textOnPrimary: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly successSurface: string;
  readonly successText: string;
  readonly warningSurface: string;
  readonly warningText: string;
  readonly dangerSurface: string;
  readonly dangerText: string;
  readonly dangerPressed: string;
}

export const lightSemanticColors: SemanticColorScheme = {
  canvas: colors.neutral[50],
  surface: colors.neutral[0],
  surfaceSubtle: colors.neutral[100],
  primary: colors.brand[600],
  primaryPressed: colors.brand[700],
  brandSoft: colors.brand[50],
  aiSurface: colors.brand[100],
  textPrimary: colors.neutral[900],
  textSecondary: colors.neutral[500],
  textOnPrimary: colors.neutral[0],
  border: colors.neutral[200],
  borderStrong: colors.neutral[300],
  successSurface: colors.success[100],
  successText: colors.success[600],
  warningSurface: colors.warning[100],
  warningText: colors.warning[600],
  dangerSurface: colors.danger[100],
  dangerText: colors.danger[600],
  dangerPressed: colors.danger[700],
};

export const darkSemanticColors: SemanticColorScheme = {
  canvas: colors.neutral[950],
  surface: colors.neutral[850],
  surfaceSubtle: colors.neutral[800],
  primary: colors.brand[500],
  primaryPressed: colors.brand[600],
  brandSoft: colors.brand[50],
  aiSurface: colors.brand[100],
  textPrimary: colors.neutral[0],
  textSecondary: colors.neutral[600],
  textOnPrimary: colors.neutral[0],
  border: colors.neutral[800],
  borderStrong: colors.neutral[700],
  successSurface: colors.success[100],
  successText: colors.success[600],
  warningSurface: colors.warning[100],
  warningText: colors.warning[600],
  dangerSurface: colors.danger[100],
  dangerText: colors.danger[600],
  dangerPressed: colors.danger[700],
};

export const themeSemanticColors = {
  light: lightSemanticColors,
  dark: darkSemanticColors,
} as const;

export const semanticColors = lightSemanticColors;

export function getSemanticColors(isDark: boolean): SemanticColorScheme {
  return isDark ? darkSemanticColors : lightSemanticColors;
}

