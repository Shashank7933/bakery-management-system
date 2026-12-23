export const colors = {
  bg: '#fafaf9',
  card: '#ffffff',
  border: '#e7e5e4',
  text: '#1c1917',
  muted: '#78716c',
  accent: '#ad611e',
  accentSoft: '#faeee0',
  accentDark: '#4a260e',
  okBg: '#dcfce7',
  okText: '#166534',
  warnBg: '#fef3c7',
  warnText: '#92400e',
  dangerBg: '#fee2e2',
  dangerText: '#991b1b',
  infoBg: '#e0f2fe',
  infoText: '#075985',
};

export function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return 'No expiry';
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
