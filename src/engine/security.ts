import type {
  DateQualifier,
  EventCategory,
  ExportedTreePayload,
  FuzzyDate,
  Gender,
  LifeEvent,
  MediaItem,
  MediaKind,
  Person,
  TreeMeta,
  Union,
  UnionType,
} from '../types/family';

export const SECURITY_LIMITS = {
  MAX_PEOPLE: 20_000,
  MAX_UNIONS: 30_000,
  MAX_EVENTS: 100_000,
  MAX_MEDIA_FILES: 2_000,
  MAX_SINGLE_FILE_BYTES: 50 * 1024 * 1024,        // 50 MB per uploaded/imported file
  MAX_JSON_BYTES: 30 * 1024 * 1024,               // 30 MB structure JSON
  MAX_ZIP_COMPRESSED_BYTES: 150 * 1024 * 1024,    // 150 MB archive ZIP
  MAX_ZIP_UNCOMPRESSED_BYTES: 250 * 1024 * 1024,  // 250 MB decompressed guard against zip bombs
  MAX_GEDCOM_BYTES: 25 * 1024 * 1024,             // 25 MB GEDCOM
  MAX_GEDCOM_LINES: 200_000,
  MAX_NAME_LEN: 120,
  MAX_PLACE_LEN: 200,
  MAX_NOTE_LEN: 140,
  MAX_BIO_LEN: 50_000,
  MAX_TRANSCRIPTION_LEN: 20_000,
} as const;

const SAFE_RASTER_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const SAFE_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);

const SAFE_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
]);

/** Active document MIME types that must never be served/opened inline as active content */
const DANGEROUS_ACTIVE_MIMES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/ecmascript',
  'text/xml',
  'application/xml',
  'text/css',
]);

const VALID_GENDERS = new Set<Gender>(['M', 'F', 'U']);
const VALID_QUALIFIERS = new Set<DateQualifier>(['exact', 'about', 'before', 'after', 'decade']);
const VALID_UNION_TYPES = new Set<UnionType>(['marriage', 'civil', 'divorced', 'widowed', 'other']);
const VALID_EVENT_CATEGORIES = new Set<EventCategory>([
  'birth',
  'death',
  'marriage',
  'education',
  'work',
  'military',
  'relocation',
  'award',
  'story',
  'other',
]);
const VALID_MEDIA_KINDS = new Set<MediaKind>(['photo', 'audio', 'document']);

/**
 * Strips prototype-pollution keys (__proto__, constructor, prototype) recursively.
 */
export function stripDangerousKeys<T>(input: T, depth = 0): T {
  if (depth > 20 || input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return Object.assign({}, clean) as T;
}

/**
 * Sanitizes MIME types so uploaded or imported files can never be executed as HTML/SVG/JS.
 */
export function sanitizeMimeType(rawMime: string | undefined, kind: MediaKind): string {
  const base = (rawMime ?? '').split(';')[0].trim().toLowerCase();
  if (!base || DANGEROUS_ACTIVE_MIMES.has(base)) {
    if (base === 'text/html' && kind === 'document') return 'text/plain';
    return 'application/octet-stream';
  }
  if (kind === 'photo') {
    return SAFE_RASTER_IMAGE_MIMES.has(base) ? base : 'application/octet-stream';
  }
  if (kind === 'audio') {
    if (SAFE_AUDIO_MIMES.has(base)) return rawMime!.trim();
    return 'application/octet-stream';
  }
  if (SAFE_RASTER_IMAGE_MIMES.has(base) || SAFE_DOC_MIMES.has(base)) {
    return base;
  }
  return 'application/octet-stream';
}

export function isSafePreviewImageMime(mimeType: string): boolean {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  return SAFE_RASTER_IMAGE_MIMES.has(base);
}

/**
 * Validates archive file paths inside imported ZIP bundles against path traversal.
 */
export function isSafeArchivePath(archivePath: string): boolean {
  if (!archivePath || archivePath.length > 260) return false;
  if (archivePath.includes('..') || archivePath.includes('\\') || archivePath.includes('\0')) {
    return false;
  }
  if (archivePath.startsWith('/') || archivePath.startsWith('.')) return false;
  return /^(photos|audio|documents)\/[a-zA-Z0-9а-яА-ЯёЁ._-]+$/.test(archivePath);
}

export function sanitizeFileName(name: string, fallback = 'file'): string {
  const base = name
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();
  return (base || fallback).slice(0, 180);
}

/**
 * Neutralizes CSV formula injection (Excel / LibreOffice DDE & formula execution).
 */
export function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const trimmedStart = str.replace(/^[\s\uFEFF]+/, '');
  const needsGuard =
    trimmedStart.startsWith('=') ||
    trimmedStart.startsWith('+') ||
    trimmedStart.startsWith('-') ||
    trimmedStart.startsWith('@') ||
    str.startsWith('\t') ||
    str.startsWith('\r');
  const safe = needsGuard ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeJsonForScriptTag(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function isSafeJpegDataUrl(url: string): boolean {
  return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url);
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/\x00/g, '').slice(0, maxLen);
}

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  const n = Math.trunc(val);
  if (n < min || n > max) return undefined;
  return n;
}

function sanitizeFuzzyDate(raw: unknown): FuzzyDate | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const qualifier: DateQualifier = VALID_QUALIFIERS.has(obj.qualifier as DateQualifier)
    ? (obj.qualifier as DateQualifier)
    : 'exact';
  const year = clampInt(obj.year, 1, 2200);
  const month = clampInt(obj.month, 1, 12);
  const day = clampInt(obj.day, 1, 31);
  const rawText = clampString(obj.raw, 60).trim() || undefined;
  if (!year && !month && !day && !rawText) return undefined;
  return { qualifier, year, month, day, raw: rawText };
}

function sanitizeId(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, 80);
  if (!trimmed || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Validates and sanitizes an untrusted JSON/ZIP tree payload before writing to IndexedDB.
 */
export function validateImportedPayload(raw: unknown): ExportedTreePayload {
  const safe = stripDangerousKeys(raw);
  if (!safe || typeof safe !== 'object') {
    throw new Error('Некорректный формат файла древа.');
  }
  const obj = safe as Record<string, unknown>;
  if (!Array.isArray(obj.people) || !Array.isArray(obj.unions)) {
    throw new Error('Файл не содержит корректных списков персон и связей.');
  }
  if (obj.people.length === 0) {
    throw new Error('В импортируемом файле нет ни одной персоны.');
  }
  if (obj.people.length > SECURITY_LIMITS.MAX_PEOPLE) {
    throw new Error(`Превышен лимит персон (${SECURITY_LIMITS.MAX_PEOPLE}).`);
  }
  if (obj.unions.length > SECURITY_LIMITS.MAX_UNIONS) {
    throw new Error(`Превышен лимит союзов (${SECURITY_LIMITS.MAX_UNIONS}).`);
  }

  const now = Date.now();
  const seenPeople = new Set<string>();
  const people: Person[] = [];

  for (const rawP of obj.people) {
    if (!rawP || typeof rawP !== 'object') continue;
    const p = rawP as Record<string, unknown>;
    const id = sanitizeId(p.id);
    if (!id || seenPeople.has(id)) continue;
    seenPeople.add(id);

    const gender: Gender = VALID_GENDERS.has(p.gender as Gender) ? (p.gender as Gender) : 'U';
    people.push({
      id,
      lastName: clampString(p.lastName, SECURITY_LIMITS.MAX_NAME_LEN).trim(),
      firstName: clampString(p.firstName, SECURITY_LIMITS.MAX_NAME_LEN).trim() || 'Без имени',
      patronymic: clampString(p.patronymic, SECURITY_LIMITS.MAX_NAME_LEN).trim(),
      birthLastName: clampString(p.birthLastName, SECURITY_LIMITS.MAX_NAME_LEN).trim(),
      gender,
      isLiving: typeof p.isLiving === 'boolean' ? p.isLiving : true,
      birthDate: sanitizeFuzzyDate(p.birthDate),
      birthPlace: clampString(p.birthPlace, SECURITY_LIMITS.MAX_PLACE_LEN).trim(),
      deathDate: sanitizeFuzzyDate(p.deathDate),
      deathPlace: clampString(p.deathPlace, SECURITY_LIMITS.MAX_PLACE_LEN).trim(),
      note: clampString(p.note, SECURITY_LIMITS.MAX_NOTE_LEN),
      biography: clampString(p.biography, SECURITY_LIMITS.MAX_BIO_LEN),
      avatarMediaId: sanitizeId(p.avatarMediaId) ?? undefined,
      isRoot: Boolean(p.isRoot),
      createdAt: typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : now,
      updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : now,
    });
  }

  if (people.length === 0) {
    throw new Error('После проверки безопасности не найдено корректных персон.');
  }

  const seenUnions = new Set<string>();
  const unions: Union[] = [];
  for (const rawU of obj.unions) {
    if (!rawU || typeof rawU !== 'object') continue;
    const u = rawU as Record<string, unknown>;
    const id = sanitizeId(u.id);
    if (!id || seenUnions.has(id)) continue;

    const partnerIds = Array.isArray(u.partnerIds)
      ? [...new Set(u.partnerIds.map(sanitizeId).filter((pid): pid is string => Boolean(pid && seenPeople.has(pid))))]
      : [];
    const childIds = Array.isArray(u.childIds)
      ? [...new Set(u.childIds.map(sanitizeId).filter((cid): cid is string => Boolean(cid && seenPeople.has(cid) && !partnerIds.includes(cid))))]
      : [];

    if (partnerIds.length === 0) continue;
    seenUnions.add(id);

    const type: UnionType = VALID_UNION_TYPES.has(u.type as UnionType) ? (u.type as UnionType) : 'marriage';
    unions.push({
      id,
      partnerIds,
      childIds,
      type,
      startDate: sanitizeFuzzyDate(u.startDate),
      endDate: sanitizeFuzzyDate(u.endDate),
      place: clampString(u.place, SECURITY_LIMITS.MAX_PLACE_LEN).trim(),
      notes: clampString(u.notes, 2000),
      createdAt: typeof u.createdAt === 'number' && Number.isFinite(u.createdAt) ? u.createdAt : now,
      updatedAt: typeof u.updatedAt === 'number' && Number.isFinite(u.updatedAt) ? u.updatedAt : now,
    });
  }

  const events: LifeEvent[] = [];
  if (Array.isArray(obj.events)) {
    const seenEvents = new Set<string>();
    for (const rawE of obj.events.slice(0, SECURITY_LIMITS.MAX_EVENTS)) {
      if (!rawE || typeof rawE !== 'object') continue;
      const e = rawE as Record<string, unknown>;
      const id = sanitizeId(e.id);
      const personId = sanitizeId(e.personId);
      if (!id || !personId || seenEvents.has(id) || !seenPeople.has(personId)) continue;
      seenEvents.add(id);

      const category: EventCategory = VALID_EVENT_CATEGORIES.has(e.category as EventCategory)
        ? (e.category as EventCategory)
        : 'other';

      events.push({
        id,
        personId,
        category,
        title: clampString(e.title, 200).trim() || 'Событие',
        date: sanitizeFuzzyDate(e.date),
        place: clampString(e.place, SECURITY_LIMITS.MAX_PLACE_LEN).trim(),
        description: clampString(e.description, 10_000),
        mediaIds: Array.isArray(e.mediaIds)
          ? e.mediaIds.map(sanitizeId).filter((mid): mid is string => Boolean(mid))
          : [],
        createdAt: typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : now,
      });
    }
  }

  const mediaManifest: Array<MediaItem & { archivePath?: string }> = [];
  if (Array.isArray(obj.mediaManifest)) {
    const seenMedia = new Set<string>();
    for (const rawM of obj.mediaManifest.slice(0, SECURITY_LIMITS.MAX_MEDIA_FILES)) {
      if (!rawM || typeof rawM !== 'object') continue;
      const m = rawM as Record<string, unknown>;
      const id = sanitizeId(m.id);
      if (!id || seenMedia.has(id)) continue;

      const kind: MediaKind = VALID_MEDIA_KINDS.has(m.kind as MediaKind)
        ? (m.kind as MediaKind)
        : 'document';
      const personIds = Array.isArray(m.personIds)
        ? [...new Set(m.personIds.map(sanitizeId).filter((pid): pid is string => Boolean(pid && seenPeople.has(pid))))]
        : [];
      if (personIds.length === 0) continue;

      const archivePath = typeof m.archivePath === 'string' && isSafeArchivePath(m.archivePath)
        ? m.archivePath
        : undefined;

      seenMedia.add(id);
      mediaManifest.push({
        id,
        personIds,
        kind,
        title: clampString(m.title, 200).trim() || 'Файл',
        category: clampString(m.category, 120).trim() || undefined,
        mimeType: sanitizeMimeType(typeof m.mimeType === 'string' ? m.mimeType : undefined, kind),
        fileName: sanitizeFileName(typeof m.fileName === 'string' ? m.fileName : 'file'),
        size: typeof m.size === 'number' && Number.isFinite(m.size) && m.size >= 0 ? m.size : 0,
        transcription: clampString(m.transcription, SECURITY_LIMITS.MAX_TRANSCRIPTION_LEN),
        dateTaken: sanitizeFuzzyDate(m.dateTaken),
        createdAt: typeof m.createdAt === 'number' && Number.isFinite(m.createdAt) ? m.createdAt : now,
        archivePath,
      });
    }
  }

  const rawMeta = (obj.meta && typeof obj.meta === 'object' ? obj.meta : {}) as Record<string, unknown>;
  const requestedFocal = sanitizeId(rawMeta.focalPersonId);
  const meta: TreeMeta = {
    id: 'main',
    title: clampString(rawMeta.title, 120).trim() || 'Семейное древо',
    focalPersonId: requestedFocal && seenPeople.has(requestedFocal) ? requestedFocal : people[0].id,
    updatedAt: now,
  };

  return {
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    mode: obj.mode === 'full_archive' ? 'full_archive' : 'structure',
    meta,
    people,
    unions,
    events,
    mediaManifest,
  };
}
