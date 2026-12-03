export type IconName =
  | 'overview'
  | 'users'
  | 'trainer'
  | 'exercise'
  | 'food'
  | 'book'
  | 'support'
  | 'shield'
  | 'correction'
  | 'ai'
  | 'jobs'
  | 'delivery'
  | 'media'
  | 'audit'
  | 'settings'
  | 'menu'
  | 'close'
  | 'collapse'
  | 'logout'
const paths: Record<IconName, string> = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  trainer: 'M12 3 3 7l9 4 9-4-9-4 M5 8v7l7 4 7-4V8 M21 7v8',
  exercise: 'M6 5 3 8l13 13 3-3L6 5 M3 3l18 18 M8 3 3 8 M21 16l-5 5',
  food: 'M5 3v7c0 3 6 3 6 0V3 M8 3v19 M20 3c-5 3-5 10 0 10V3v19',
  book: 'M12 5v16 M12 5C8 2 4 3 2 4v16c4-2 7-2 10 1 3-3 6-3 10-1V4c-4-2-7-2-10 1',
  support:
    'M4 14v-3a8 8 0 0 1 16 0v3 M4 12H2v7h4v-7H4 M20 12h2v7h-4v-7h2 M20 19c0 3-4 3-8 3',
  shield: 'M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6l-9-4 M8 12l3 3 5-6',
  correction: 'm16 3 5 5-12 12-6 1 1-6L16 3 M14 5l5 5',
  ai: 'm12 3 3 6 6 3-6 3-3 6-3-6-6-3 6-3 3-6',
  jobs: 'M8 3h8v4H8z M8 5H4v16h16V5h-4 M8 12h8 M8 16h5',
  delivery: 'M3 5h18v14H3z M3 5l9 8 9-8',
  media: 'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M16 7h.01',
  audit: 'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  close: 'm6 6 12 12 M6 18 18 6',
  collapse: 'M3 3h18v18H3z M8 3v18 M16 8l-4 4 4 4',
  logout: 'M9 3H3v18h6 M9 12h12 M17 8l4 4-4 4',
}
export function AdminIcon({ name }: { name: IconName }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
