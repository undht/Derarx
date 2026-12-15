import type { Person } from '../types/family';

export interface DuplicateMatch {
  person: Person;
  score: number;
  reasons: string[];
}

function norm(s?: string): string {
  return (s ?? '').trim().toLowerCase().replace(/ё/g, 'е');
}

export function findPotentialDuplicates(target: Person, allPeople: Person[]): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const tFirst = norm(target.firstName);
  const tLast = norm(target.lastName);
  const tBirthLast = norm(target.birthLastName);
  const tPatr = norm(target.patronymic);
  const tYear = target.birthDate?.year;

  for (const p of allPeople) {
    if (p.id === target.id) continue;
    let score = 0;
    const reasons: string[] = [];

    const pFirst = norm(p.firstName);
    const pLast = norm(p.lastName);
    const pBirthLast = norm(p.birthLastName);
    const pPatr = norm(p.patronymic);

    if (tFirst && pFirst && tFirst === pFirst) {
      score += 35;
      reasons.push('совпадает имя');
    }

    const lastMatches =
      (tLast && (tLast === pLast || tLast === pBirthLast)) ||
      (tBirthLast && (tBirthLast === pLast || tBirthLast === pBirthLast));
    if (lastMatches) {
      score += 35;
      reasons.push('совпадает фамилия');
    }

    if (tPatr && pPatr && tPatr === pPatr) {
      score += 20;
      reasons.push('совпадает отчество');
    }

    if (tYear && p.birthDate?.year) {
      const diff = Math.abs(tYear - p.birthDate.year);
      if (diff === 0) {
        score += 30;
        reasons.push('одинаковый год рождения');
      } else if (diff <= 2) {
        score += 15;
        reasons.push('близкий год рождения');
      }
    }

    if (score >= 50) {
      matches.push({ person: p, score, reasons });
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}
