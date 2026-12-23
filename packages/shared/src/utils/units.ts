import type { IngredientUnit } from '../types/database';

export function formatQuantity(value: number, unit: IngredientUnit): string {
  if (unit === 'g' && Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(2).replace(/\.?0+$/, '')} kg`;
  }
  if (unit === 'ml' && Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(2).replace(/\.?0+$/, '')} L`;
  }
  return `${Number(value.toFixed(2))} ${unit}`;
}

export function daysUntilExpiry(expiresOn: string | null): number | null {
  if (!expiresOn) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${expiresOn}T00:00:00`);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}
