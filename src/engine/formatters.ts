import type { FuzzyDate, Person, UnionType } from '../types/family';

const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'май', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

export function formatFuzzyDate(d?: FuzzyDate): string {
  if (!d) return '';
  if (d.raw && !d.year) return d.raw;
  if (!d.year) return '';

  const prefix =
    d.qualifier === 'about'
      ? 'ок. '
      : d.qualifier === 'before'
        ? 'до '
        : d.qualifier === 'after'
          ? 'после '
          : '';

  if (d.qualifier === 'decade') {
    const dec = Math.floor(d.year / 10) * 10;
    return `${dec}-е`;
  }

  const parts: string[] = [];
  if (d.day) parts.push(String(d.day));
  if (d.month && d.month >= 1 && d.month <= 12) {
    parts.push(MONTHS_SHORT[d.month - 1]);
  }
  parts.push(String(d.year));
  return `${prefix}${parts.join(' ')}`;
}

export function formatYearShort(d?: FuzzyDate): string {
  if (!d) return '';
  if (!d.year) return d.raw ?? '';
  if (d.qualifier === 'decade') return `${Math.floor(d.year / 10) * 10}-е`;
  const p =
    d.qualifier === 'about'
      ? '~'
      : d.qualifier === 'before'
        ? '<'
        : d.qualifier === 'after'
          ? '>'
          : '';
  return `${p}${d.year}`;
}

export function formatLifespan(p: Person): string {
  const b = formatYearShort(p.birthDate);
  const d = formatYearShort(p.deathDate);
  if (b && d) return `${b} — ${d}`;
  if (b && !p.isLiving) return `${b} — ?`;
  if (b) return `р. ${b}`;
  if (d) return `? — ${d}`;
  return p.isLiving ? '' : 'умер(ла)';
}

export function formatFullName(p: Person): string {
  return [p.lastName, p.firstName, p.patronymic].filter(Boolean).join(' ').trim() || 'Без имени';
}

export function formatShortName(p: Person): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || 'Без имени';
}

export function getInitials(p: Person): string {
  const a = p.firstName?.trim()[0] ?? '';
  const b = p.lastName?.trim()[0] ?? '';
  return (a + b).toUpperCase() || '?';
}

export function formatUnionType(type: UnionType): string {
  switch (type) {
    case 'marriage':
      return 'Официальный брак';
    case 'civil':
      return 'Гражданский брак';
    case 'divorced':
      return 'Развод';
    case 'widowed':
      return 'Вдовец / Вдова';
    default:
      return 'Союз';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}
