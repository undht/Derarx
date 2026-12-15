import test from 'node:test';
import assert from 'node:assert/strict';
import type { Person, Union } from '../types/family';
import { buildGraphIndex, computeAllKinshipLabels, getKinshipLabel } from './kinship';
import { computeFilterCounts, getVisiblePersonIds } from './filters';
import { computeTreeLayout } from './layout';
import { findPotentialDuplicates } from './duplicates';
import { formatFuzzyDate, formatLifespan } from './formatters';
import {
  escapeHtml,
  escapeJsonForScriptTag,
  isSafeArchivePath,
  isSafeJpegDataUrl,
  isSafePreviewImageMime,
  sanitizeCsvCell,
  sanitizeMimeType,
  stripDangerousKeys,
  validateImportedPayload,
} from './security';

function mkPerson(
  id: string,
  firstName: string,
  lastName: string,
  gender: 'M' | 'F' | 'U' = 'M',
  year?: number,
  isRoot = false
): Person {
  return {
    id,
    firstName,
    lastName,
    patronymic: '',
    birthLastName: '',
    gender,
    isLiving: true,
    birthDate: year ? { qualifier: 'exact', year } : undefined,
    birthPlace: '',
    deathPlace: '',
    note: '',
    biography: '',
    isRoot,
    createdAt: 1,
    updatedAt: 1,
  };
}

function mkUnion(id: string, partnerIds: string[], childIds: string[]): Union {
  return {
    id,
    partnerIds,
    childIds,
    type: 'marriage',
    place: '',
    notes: '',
    createdAt: 1,
    updatedAt: 1,
  };
}

const samplePeople: Person[] = [
  mkPerson('gf', 'Александр', 'Соколов', 'M', 1948),
  mkPerson('gm1', 'Мария', 'Соколова', 'F', 1950),
  mkPerson('gm2', 'Елена', 'Соколова', 'F', 1955),
  mkPerson('dad', 'Дмитрий', 'Соколов', 'M', 1974),
  mkPerson('mom', 'Ольга', 'Соколова', 'F', 1976),
  mkPerson('uncle', 'Игорь', 'Соколов', 'M', 1982),
  mkPerson('me', 'Алексей', 'Соколов', 'M', 2002, true),
  mkPerson('sis', 'Анна', 'Соколова', 'F', 2005),
];

const sampleUnions: Union[] = [
  mkUnion('u1', ['gf', 'gm1'], ['dad']),
  mkUnion('u2', ['gf', 'gm2'], ['uncle']),
  mkUnion('u3', ['dad', 'mom'], ['me', 'sis']),
];

test('computeAllKinshipLabels matches getKinshipLabel for every person', () => {
  const index = buildGraphIndex(samplePeople, sampleUnions);
  const batch = computeAllKinshipLabels(index, 'me');

  assert.equal(batch.get('me'), 'Центр древа');
  assert.equal(batch.get('dad'), 'Отец');
  assert.equal(batch.get('mom'), 'Мать');
  assert.equal(batch.get('sis'), 'Сестра');
  assert.equal(batch.get('gf'), 'Дедушка');
  assert.equal(batch.get('gm1'), 'Бабушка');
  assert.equal(batch.get('uncle'), 'Дядя');

  for (const p of samplePeople) {
    assert.equal(batch.get(p.id), getKinshipLabel(index, 'me', p.id));
  }
});

test('filter visibility and computeFilterCounts are consistent across bloodline modes', () => {
  const index = buildGraphIndex(samplePeople, sampleUnions);
  const filters = {
    focalPersonId: 'me',
    maxGenerations: 7,
    bloodline: 'all' as const,
    showPhotos: true,
    showDates: true,
    showMediaBadges: true,
  };

  const counts = computeFilterCounts(samplePeople, sampleUnions, filters, index);
  assert.equal(counts.all, 8);
  // gm2 is partner of gf (non-blood to me), so blood_only excludes gm2
  assert.equal(counts.blood_only, 7);
  assert.equal(counts.blood_with_partners, 8);
  // direct_with_partners includes me, dad, mom, gf, gm1 + gm2 (partner of gf) = 6 (excludes sis & uncle)
  assert.equal(counts.direct_with_partners, 6);

  // Generation limit 1 from 'me': me (0), sis (0), dad (-1), mom (-1), uncle (-1) = 5
  const gen1 = getVisiblePersonIds(samplePeople, sampleUnions, 'me', 'all', 1, index);
  assert.equal(gen1.size, 5);
  assert.equal(gen1.has('uncle'), true);
  assert.equal(gen1.has('gf'), false);
});

test('computeTreeLayout produces zero overlapping cards', () => {
  const visible = new Set(samplePeople.map((p) => p.id));
  const layout = computeTreeLayout(samplePeople, sampleUnions, visible, 'me');
  assert.equal(layout.cards.length, samplePeople.length);
  assert.equal(layout.unions.length, sampleUnions.length);

  for (let i = 0; i < layout.cards.length; i++) {
    for (let j = i + 1; j < layout.cards.length; j++) {
      const a = layout.cards[i];
      const b = layout.cards[j];
      const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
      const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
      assert.equal(overlapX && overlapY, false, `Cards ${a.person.id} and ${b.person.id} overlap`);
    }
  }
});

test('security: MIME sanitization blocks active XSS formats', () => {
  assert.equal(sanitizeMimeType('image/svg+xml', 'photo'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('text/html', 'document'), 'text/plain');
  assert.equal(sanitizeMimeType('application/javascript', 'document'), 'application/octet-stream');
  assert.equal(sanitizeMimeType('image/jpeg', 'photo'), 'image/jpeg');
  assert.equal(isSafePreviewImageMime('image/svg+xml'), false);
  assert.equal(isSafePreviewImageMime('image/webp'), true);
});

test('security: CSV formula injection is neutralized', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+1+1'), `"'` + `+1+1"`);
  assert.equal(sanitizeCsvCell('-2+3'), `"'` + `-2+3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(sanitizeCsvCell('Соколов'), `"Соколов"`);
});

test('security: archive path traversal and unsafe HTML/JSON script escapes are blocked', () => {
  assert.equal(isSafeArchivePath('photos/m_123_avatar.jpg'), true);
  assert.equal(isSafeArchivePath('../etc/passwd'), false);
  assert.equal(isSafeArchivePath('photos/../../evil.js'), false);
  assert.equal(isSafeArchivePath('/photos/a.jpg'), false);
  assert.equal(isSafeJpegDataUrl('data:image/jpeg;base64,ABC123+=='), true);
  assert.equal(isSafeJpegDataUrl('javascript:alert(1)'), false);
  assert.equal(escapeHtml('<script>alert("x")</script>').includes('<script>'), false);
  assert.equal(escapeJsonForScriptTag('{"a":"</script>"}').includes('</script>'), false);
});

test('security: prototype pollution and malformed import payloads are sanitized', () => {
  const malicious = JSON.parse(
    '{"__proto__":{"polluted":true},"people":[{"id":"p_1","firstName":"Иван","lastName":"Иванов","gender":"INVALID","isLiving":true}],"unions":[{"id":"u_1","partnerIds":["p_1","missing"],"childIds":["p_1"]}]}'
  );
  const stripped = stripDangerousKeys(malicious) as Record<string, unknown>;
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(stripped, '__proto__'), false);

  const validated = validateImportedPayload(malicious);
  assert.equal(validated.people.length, 1);
  assert.equal(validated.people[0].gender, 'U');
  // Self-child and missing partner must be filtered out
  assert.deepEqual(validated.unions[0].partnerIds, ['p_1']);
  assert.deepEqual(validated.unions[0].childIds, []);
});

test('duplicates and date formatters handle Cyrillic and fuzzy dates', () => {
  const p1 = mkPerson('a', 'Алёна', 'Волкова', 'F', 1985);
  const p2 = mkPerson('b', 'Алена', 'Волкова', 'F', 1986);
  const dupes = findPotentialDuplicates(p1, [p1, p2]);
  assert.equal(dupes.length, 1);
  assert.equal(dupes[0].person.id, 'b');

  assert.equal(formatFuzzyDate({ qualifier: 'about', year: 1943 }), 'ок. 1943');
  assert.equal(formatFuzzyDate({ qualifier: 'decade', year: 1974 }), '1970-е');
  assert.equal(formatLifespan(p1), 'р. 1985');
});
