import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { db, createId } from '../db/database';
import { clearThumbCache, generateThumbnailBlob } from '../db/mediaCache';
import {
  SECURITY_LIMITS,
  escapeHtml,
  escapeJsonForScriptTag,
  isSafeArchivePath,
  isSafeJpegDataUrl,
  isSafePreviewImageMime,
  sanitizeCsvCell,
  sanitizeFileName,
  sanitizeMimeType,
  validateImportedPayload,
} from '../engine/security';
import type {
  ExportedTreePayload,
  Gender,
  LifeEvent,
  MediaBlobRecord,
  MediaItem,
  Person,
  TreeMeta,
  Union,
} from '../types/family';
import {
  formatFullName,
  formatFuzzyDate,
  formatLifespan,
  getInitials,
} from '../engine/formatters';
import { CARD_HEIGHT, CARD_WIDTH, type LayoutResult } from '../engine/layout';

function bytesToBlob(bytes: Uint8Array, type: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFileName(filename, 'drevo-export');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

async function readMetadataState(): Promise<{
  meta: TreeMeta;
  people: Person[];
  unions: Union[];
  events: LifeEvent[];
  media: MediaItem[];
}> {
  const [meta, people, unions, events, media] = await Promise.all([
    db.meta.get('main'),
    db.people.toArray(),
    db.unions.toArray(),
    db.events.toArray(),
    db.media.toArray(),
  ]);
  return {
    meta: meta ?? { id: 'main', title: 'Семейное древо', updatedAt: Date.now() },
    people,
    unions,
    events,
    media,
  };
}

/** 1. Export Structure-Only JSON (lightweight, zero media blobs) */
export async function exportStructureJson(): Promise<void> {
  const { meta, people, unions, events } = await readMetadataState();
  const payload: ExportedTreePayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    mode: 'structure',
    meta,
    people,
    unions,
    events,
    mediaManifest: [],
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownload(blob, `drevo-structure-${dateStamp()}.json`);
}

/** 2. Export Full Family Archive ZIP (streams each blob on demand from mediaBlobs) */
export async function exportFullArchiveZip(
  onProgress?: (msg: string) => void
): Promise<void> {
  onProgress?.('Чтение локальной базы IndexedDB...');
  const { meta, people, unions, events, media } = await readMetadataState();

  const files: Record<string, Uint8Array> = {};
  const manifest: ExportedTreePayload['mediaManifest'] = [];

  for (let i = 0; i < media.length; i++) {
    const item = media[i];
    onProgress?.(`Упаковка файла ${i + 1} из ${media.length}: ${item.fileName}`);
    const blobRec = await db.mediaBlobs.get(item.id);
    if (!blobRec?.blob) continue;

    const folder =
      item.kind === 'photo' ? 'photos' : item.kind === 'audio' ? 'audio' : 'documents';
    const archivePath = `${folder}/${item.id}_${sanitizeFileName(item.fileName, 'file')}`;
    const buf = new Uint8Array(await blobRec.blob.arrayBuffer());
    files[archivePath] = buf;
    manifest.push({ ...item, archivePath });
  }

  const payload: ExportedTreePayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    mode: 'full_archive',
    meta,
    people,
    unions,
    events,
    mediaManifest: manifest,
  };

  files['tree.json'] = strToU8(JSON.stringify(payload, null, 2));
  files['README.txt'] = strToU8(
    [
      'ДРЕВО АРХИВ — Полный локальный семейный архив',
      `Дата создания: ${new Date().toLocaleString('ru-RU')}`,
      `Персон: ${people.length}, Союзов: ${unions.length}, Медиафайлов: ${manifest.length}`,
      '',
      'Структура:',
      '  tree.json    — граф древа, биографии, события и расшифровки',
      '  photos/      — фотографии и портреты',
      '  audio/       — голосовые записи родственников',
      '  documents/   — сканы, призывные листы, свидетельства, текстовые документы',
      '',
      'Для восстановления загрузите этот .zip файл в разделе «Экспорт и архив -> Данные».',
    ].join('\n')
  );

  onProgress?.('Сжатие архива ZIP...');
  const zipped = zipSync(files, { level: 1 });
  triggerDownload(
    bytesToBlob(zipped, 'application/zip'),
    `drevo-full-archive-${dateStamp()}.zip`
  );
  onProgress?.('');
}

/** 3. Hardened Import for JSON, Full Archive ZIP (with zip-bomb & path guards), or GEDCOM (.ged) */
export async function importArchiveFile(
  file: File,
  onProgress?: (msg: string) => void
): Promise<{ peopleCount: number; mediaCount: number }> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.ged')) {
    if (file.size > SECURITY_LIMITS.MAX_GEDCOM_BYTES) {
      throw new Error('Файл GEDCOM слишком большой (максимум 25 МБ).');
    }
    onProgress?.('Разбор и проверка файла GEDCOM...');
    const text = await file.text();
    return importGedcomText(text);
  }

  if (name.endsWith('.json')) {
    if (file.size > SECURITY_LIMITS.MAX_JSON_BYTES) {
      throw new Error('JSON-файл слишком большой (максимум 30 МБ).');
    }
    onProgress?.('Проверка структуры JSON...');
    const raw = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Повреждённый JSON-файл.');
    }
    const validated = validateImportedPayload(parsed);
    await restorePayloadToDb(validated, [], []);
    return { peopleCount: validated.people.length, mediaCount: 0 };
  }

  if (name.endsWith('.zip')) {
    if (file.size > SECURITY_LIMITS.MAX_ZIP_COMPRESSED_BYTES) {
      throw new Error('ZIP-архив превышает максимальный размер 150 МБ.');
    }
    onProgress?.('Проверка и распаковка ZIP-архива...');
    const buf = new Uint8Array(await file.arrayBuffer());

    let totalUncompressed = 0;
    let fileCount = 0;
    const entries = unzipSync(buf, {
      filter: (info) => {
        fileCount++;
        if (fileCount > SECURITY_LIMITS.MAX_MEDIA_FILES + 20) {
          throw new Error('В архиве слишком много файлов.');
        }
        if (info.originalSize > SECURITY_LIMITS.MAX_SINGLE_FILE_BYTES) {
          throw new Error(`Файл «${info.name}» в архиве превышает лимит 50 МБ.`);
        }
        totalUncompressed += info.originalSize;
        if (totalUncompressed > SECURITY_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES) {
          throw new Error('Превышен безопасный лимит распакованного размера архива (250 МБ).');
        }
        return info.name === 'tree.json' || isSafeArchivePath(info.name);
      },
    });

    const treeBytes = entries['tree.json'];
    if (!treeBytes) {
      throw new Error('Внутри ZIP-архива не найден файл tree.json.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(strFromU8(treeBytes));
    } catch {
      throw new Error('Файл tree.json внутри архива повреждён.');
    }
    const validated = validateImportedPayload(parsed);

    const restoredMeta: MediaItem[] = [];
    const restoredBlobs: MediaBlobRecord[] = [];
    const manifest = validated.mediaManifest;

    for (let i = 0; i < manifest.length; i++) {
      const m = manifest[i];
      onProgress?.(`Восстановление файла ${i + 1} из ${manifest.length}...`);
      if (!m.archivePath || !isSafeArchivePath(m.archivePath)) continue;
      const bytes = entries[m.archivePath];
      if (!bytes) continue;

      const safeMime = sanitizeMimeType(m.mimeType, m.kind);
      const blob = bytesToBlob(bytes, safeMime);
      const thumbBlob =
        m.kind === 'photo' || isSafePreviewImageMime(safeMime)
          ? await generateThumbnailBlob(blob, 144)
          : undefined;

      const { archivePath: _ap, ...metaOnly } = m;
      restoredMeta.push({
        ...metaOnly,
        mimeType: safeMime,
        size: blob.size,
        hasThumb: Boolean(thumbBlob),
      });
      restoredBlobs.push({ id: m.id, blob, thumbBlob });
    }

    await restorePayloadToDb(validated, restoredMeta, restoredBlobs);
    onProgress?.('');
    return { peopleCount: validated.people.length, mediaCount: restoredMeta.length };
  }

  throw new Error('Поддерживаются файлы .json, .zip (полный архив) и .ged (GEDCOM).');
}

async function restorePayloadToDb(
  data: ExportedTreePayload,
  mediaItems: MediaItem[],
  mediaBlobs: MediaBlobRecord[]
): Promise<void> {
  clearThumbCache();
  await db.transaction(
    'rw',
    [db.people, db.unions, db.events, db.media, db.mediaBlobs, db.meta],
    async () => {
      await db.people.clear();
      await db.unions.clear();
      await db.events.clear();
      await db.media.clear();
      await db.mediaBlobs.clear();

      if (data.people.length > 0) await db.people.bulkPut(data.people);
      if (data.unions.length > 0) await db.unions.bulkPut(data.unions);
      if (data.events.length > 0) await db.events.bulkPut(data.events);
      if (mediaItems.length > 0) await db.media.bulkPut(mediaItems);
      if (mediaBlobs.length > 0) await db.mediaBlobs.bulkPut(mediaBlobs);
      await db.meta.put({
        id: 'main',
        title: data.meta.title || 'Семейное древо',
        focalPersonId: data.meta.focalPersonId ?? data.people[0]?.id,
        updatedAt: Date.now(),
      });
    }
  );
}

/** 4. Export GEDCOM 5.5.1 (UTF-8) */
export async function exportGedcom(): Promise<void> {
  const { people, unions } = await readMetadataState();
  const lines: string[] = [
    '0 HEAD',
    '1 SOUR DREVO_ARCHIVE',
    '2 NAME Drevo Local Family Archive',
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
  ];

  const indiMap = new Map<string, string>();
  people.forEach((p, idx) => indiMap.set(p.id, `@I${idx + 1}@`));

  const famMap = new Map<string, string>();
  unions.forEach((u, idx) => famMap.set(u.id, `@F${idx + 1}@`));

  const pMap = new Map(people.map((p) => [p.id, p]));
  const monthsGed = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
  ];
  const fmtGedDate = (d?: Person['birthDate']): string => {
    if (!d?.year) return '';
    const prefix =
      d.qualifier === 'about'
        ? 'ABT '
        : d.qualifier === 'before'
          ? 'BEF '
          : d.qualifier === 'after'
            ? 'AFT '
            : '';
    const parts: string[] = [];
    if (d.day) parts.push(String(d.day));
    if (d.month && d.month >= 1 && d.month <= 12) parts.push(monthsGed[d.month - 1]);
    parts.push(String(d.year));
    return `${prefix}${parts.join(' ')}`;
  };

  for (const p of people) {
    const id = indiMap.get(p.id)!;
    lines.push(`0 ${id} INDI`);
    const given = [p.firstName, p.patronymic].filter(Boolean).join(' ').trim();
    lines.push(`1 NAME ${given} /${p.lastName || ''}/`);
    if (p.gender === 'M' || p.gender === 'F') lines.push(`1 SEX ${p.gender}`);
    if (p.birthDate?.year || p.birthPlace) {
      lines.push('1 BIRT');
      const d = fmtGedDate(p.birthDate);
      if (d) lines.push(`2 DATE ${d}`);
      if (p.birthPlace) lines.push(`2 PLAC ${p.birthPlace}`);
    }
    if (!p.isLiving) {
      lines.push('1 DEAT Y');
      const d = fmtGedDate(p.deathDate);
      if (d) lines.push(`2 DATE ${d}`);
      if (p.deathPlace) lines.push(`2 PLAC ${p.deathPlace}`);
    }
    const noteText = [p.note, p.biography].filter(Boolean).join('\n').trim();
    if (noteText) {
      const noteLines = noteText.split(/\r?\n/);
      lines.push(`1 NOTE ${noteLines[0]}`);
      for (let i = 1; i < noteLines.length; i++) {
        lines.push(`2 CONT ${noteLines[i]}`);
      }
    }
    for (const u of unions) {
      if (u.partnerIds.includes(p.id)) lines.push(`1 FAMS ${famMap.get(u.id)}`);
      if (u.childIds.includes(p.id)) lines.push(`1 FAMC ${famMap.get(u.id)}`);
    }
  }

  for (const u of unions) {
    const fid = famMap.get(u.id)!;
    lines.push(`0 ${fid} FAM`);
    for (const pid of u.partnerIds) {
      const ref = indiMap.get(pid);
      if (!ref) continue;
      const g = pMap.get(pid)?.gender;
      lines.push(`1 ${g === 'F' ? 'WIFE' : 'HUSB'} ${ref}`);
    }
    for (const cid of u.childIds) {
      const ref = indiMap.get(cid);
      if (ref) lines.push(`1 CHIL ${ref}`);
    }
    if (u.type === 'divorced') lines.push('1 DIV Y');
  }

  lines.push('0 TRLR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `drevo-${dateStamp()}.ged`);
}

async function importGedcomText(
  text: string
): Promise<{ peopleCount: number; mediaCount: number }> {
  const lines = text.split(/\r?\n/);
  if (lines.length > SECURITY_LIMITS.MAX_GEDCOM_LINES) {
    throw new Error(`Слишком много строк в GEDCOM-файле (максимум ${SECURITY_LIMITS.MAX_GEDCOM_LINES}).`);
  }

  const now = Date.now();
  const indiIdMap = new Map<string, string>();
  const people: Person[] = [];
  const unions: Union[] = [];

  let currentKind: 'INDI' | 'FAM' | null = null;
  let currentPerson: Person | null = null;
  let currentUnion: Union | null = null;
  let subTag = '';

  const getOrCreatePersonId = (gedRef: string) => {
    let id = indiIdMap.get(gedRef);
    if (!id) {
      id = createId('p');
      indiIdMap.set(gedRef, id);
    }
    return id;
  };

  const extractYear = (s: string): number | undefined => {
    const m = s.match(/\b(1\d{3}|20\d{2})\b/);
    return m ? Number(m[1]) : undefined;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^(\d+)\s+(@[^@]+@)?\s*([A-Z0-9_]+)\s*(.*)$/);
    if (!m) continue;
    const level = Number(m[1]);
    const xref = m[2];
    const tag = m[3];
    const val = (m[4] ?? '').trim();

    if (level === 0) {
      currentPerson = null;
      currentUnion = null;
      currentKind = null;
      subTag = '';

      if (tag === 'INDI' && xref && people.length < SECURITY_LIMITS.MAX_PEOPLE) {
        currentKind = 'INDI';
        currentPerson = {
          id: getOrCreatePersonId(xref),
          lastName: '',
          firstName: 'Без имени',
          patronymic: '',
          birthLastName: '',
          gender: 'U',
          isLiving: true,
          birthPlace: '',
          deathPlace: '',
          note: '',
          biography: '',
          createdAt: now,
          updatedAt: now,
        };
        people.push(currentPerson);
      } else if (tag === 'FAM' && xref && unions.length < SECURITY_LIMITS.MAX_UNIONS) {
        currentKind = 'FAM';
        currentUnion = {
          id: createId('u'),
          partnerIds: [],
          childIds: [],
          type: 'marriage',
          place: '',
          notes: '',
          createdAt: now,
          updatedAt: now,
        };
        unions.push(currentUnion);
      }
      continue;
    }

    if (currentKind === 'INDI' && currentPerson) {
      if (level === 1) {
        subTag = tag;
        if (tag === 'NAME') {
          const slashMatch = val.match(/^(.*?)\s*\/(.*?)\//);
          if (slashMatch) {
            const givenParts = slashMatch[1].trim().split(/\s+/).filter(Boolean);
            currentPerson.firstName = (givenParts[0] || 'Без имени').slice(0, 120);
            currentPerson.patronymic = givenParts.slice(1).join(' ').slice(0, 120);
            currentPerson.lastName = slashMatch[2].trim().slice(0, 120);
          } else {
            currentPerson.firstName = (val || 'Без имени').slice(0, 120);
          }
        } else if (tag === 'SEX') {
          const g: Gender = val === 'M' ? 'M' : val === 'F' ? 'F' : 'U';
          currentPerson.gender = g;
        } else if (tag === 'DEAT') {
          currentPerson.isLiving = false;
        } else if (tag === 'NOTE') {
          currentPerson.biography = val.slice(0, SECURITY_LIMITS.MAX_BIO_LEN);
        }
      } else if (level === 2) {
        if (subTag === 'BIRT' && tag === 'DATE') {
          const year = extractYear(val);
          if (year) currentPerson.birthDate = { qualifier: 'exact', year };
        } else if (subTag === 'BIRT' && tag === 'PLAC') {
          currentPerson.birthPlace = val.slice(0, SECURITY_LIMITS.MAX_PLACE_LEN);
        } else if (subTag === 'DEAT' && tag === 'DATE') {
          const year = extractYear(val);
          if (year) currentPerson.deathDate = { qualifier: 'exact', year };
        } else if (subTag === 'DEAT' && tag === 'PLAC') {
          currentPerson.deathPlace = val.slice(0, SECURITY_LIMITS.MAX_PLACE_LEN);
        } else if (subTag === 'NOTE' && (tag === 'CONT' || tag === 'CONC')) {
          currentPerson.biography = (
            currentPerson.biography +
            (tag === 'CONT' ? '\n' : '') +
            val
          ).slice(0, SECURITY_LIMITS.MAX_BIO_LEN);
        }
      }
    } else if (currentKind === 'FAM' && currentUnion && level === 1) {
      if ((tag === 'HUSB' || tag === 'WIFE') && val.startsWith('@')) {
        const pid = getOrCreatePersonId(val);
        if (!currentUnion.partnerIds.includes(pid)) currentUnion.partnerIds.push(pid);
      } else if (tag === 'CHIL' && val.startsWith('@')) {
        const cid = getOrCreatePersonId(val);
        if (!currentUnion.childIds.includes(cid)) currentUnion.childIds.push(cid);
      } else if (tag === 'DIV') {
        currentUnion.type = 'divorced';
      }
    }
  }

  if (people.length === 0) {
    throw new Error('В GEDCOM-файле не найдено ни одной персоны.');
  }
  people[0].isRoot = true;

  const validated = validateImportedPayload({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    mode: 'structure',
    meta: {
      id: 'main',
      title: 'Импортированное древо (GEDCOM)',
      focalPersonId: people[0].id,
      updatedAt: now,
    },
    people,
    unions,
    events: [],
    mediaManifest: [],
  });

  await restorePayloadToDb(validated, [], []);
  return { peopleCount: validated.people.length, mediaCount: 0 };
}

/** 5. Export UTF-8 CSV table with formula-injection neutralization */
export async function exportPeopleCsv(): Promise<void> {
  const { people } = await readMetadataState();
  const header = [
    'Фамилия',
    'Имя',
    'Отчество',
    'Фамилия при рождении',
    'Пол',
    'Статус',
    'Дата рождения',
    'Место рождения',
    'Дата смерти',
    'Место смерти',
    'Примечание',
  ];
  const rows = people.map((p) =>
    [
      p.lastName,
      p.firstName,
      p.patronymic,
      p.birthLastName,
      p.gender === 'M' ? 'М' : p.gender === 'F' ? 'Ж' : 'Неизвестно',
      p.isLiving ? 'Жив(а)' : 'Умер(ла)',
      formatFuzzyDate(p.birthDate),
      p.birthPlace,
      formatFuzzyDate(p.deathDate),
      p.deathPlace,
      p.note,
    ]
      .map(sanitizeCsvCell)
      .join(';')
  );
  const csv = '\uFEFF' + [header.map(sanitizeCsvCell).join(';'), ...rows].join('\r\n');
  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    `drevo-spisok-${dateStamp()}.csv`
  );
}

/** 6. Export Hardened Standalone Offline HTML Viewer (zero innerHTML / XSS-proof) */
export async function exportOfflineHtmlViewer(layout: LayoutResult): Promise<void> {
  const { meta, people } = await readMetadataState();

  const avatarDataUrls: Record<string, string> = {};
  for (const p of people) {
    if (!p.avatarMediaId) continue;
    const blobRec = await db.mediaBlobs.get(p.avatarMediaId);
    if (!blobRec?.blob) continue;
    try {
      const dataUrl = await blobToSmallJpegDataUrl(blobRec.thumbBlob ?? blobRec.blob, 160);
      if (isSafeJpegDataUrl(dataUrl)) {
        avatarDataUrls[p.id] = dataUrl;
      }
    } catch {
      // skip invalid image
    }
  }

  const num = (n: number) => (Number.isFinite(n) ? Number(n.toFixed(2)) : 0);

  const linesSvg: string[] = [];
  for (const u of layout.unions) {
    const partnerCards = u.partnerIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const childCards = u.childIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const stroke = u.type === 'divorced' ? '#e11d48' : u.isLongDistance ? '#7c3aed' : '#2563eb';
    const dash = u.type === 'civil' || u.type === 'divorced' ? ' stroke-dasharray="6 4"' : '';

    for (const pc of partnerCards) {
      const px =
        !u.isLongDistance && partnerCards.length === 2
          ? pc.x + CARD_WIDTH / 2 < u.x
            ? pc.x + CARD_WIDTH
            : pc.x
          : pc.x + CARD_WIDTH / 2;
      const py =
        !u.isLongDistance && partnerCards.length === 2
          ? pc.y + CARD_HEIGHT / 2
          : pc.y + CARD_HEIGHT;

      if (!u.isLongDistance && partnerCards.length === 2) {
        linesSvg.push(
          `<line x1="${num(px)}" y1="${num(py)}" x2="${num(u.x)}" y2="${num(u.y)}" stroke="${stroke}" stroke-width="2"${dash}/>`
        );
      } else {
        const cy = Math.max(py, u.y) + 20;
        linesSvg.push(
          `<path d="M ${num(px)} ${num(py)} C ${num(px)} ${num(cy)}, ${num(u.x)} ${num(cy)}, ${num(u.x)} ${num(u.y)}" fill="none" stroke="${stroke}" stroke-width="2"${dash}/>`
        );
      }
    }

    if (childCards.length > 0) {
      const minChildY = Math.min(...childCards.map((c) => c.y));
      const busY = Math.max(u.y + 18, minChildY - 34);
      linesSvg.push(
        `<line x1="${num(u.x)}" y1="${num(u.y)}" x2="${num(u.x)}" y2="${num(busY)}" stroke="#94a3b8" stroke-width="2"/>`
      );
      for (const cc of childCards) {
        const cx = cc.x + CARD_WIDTH / 2;
        linesSvg.push(
          `<path d="M ${num(u.x)} ${num(busY)} L ${num(cx)} ${num(busY)} L ${num(cx)} ${num(cc.y)}" fill="none" stroke="#94a3b8" stroke-width="2"/>`
        );
      }
    }
  }

  const cardsHtml = layout.cards
    .map((c) => {
      const p = c.person;
      const img = avatarDataUrls[p.id];
      const border = p.gender === 'M' ? '#38bdf8' : p.gender === 'F' ? '#fda4af' : '#cbd5e1';
      return `<div class="card" data-id="${escapeHtml(p.id)}" style="left:${num(c.x)}px;top:${num(c.y)}px;width:${num(c.width)}px;height:${num(c.height)}px">
        <div class="av" style="border-color:${border}">${
          img && isSafeJpegDataUrl(img)
            ? `<img src="${img}" alt=""/>`
            : escapeHtml(getInitials(p))
        }</div>
        <div class="info">
          <div class="ln">${escapeHtml(p.lastName || '—')}</div>
          <div class="fn">${escapeHtml([p.firstName, p.patronymic].filter(Boolean).join(' '))}</div>
          <div class="dt">${escapeHtml(formatLifespan(p))}</div>
        </div>
      </div>`;
    })
    .join('\n');

  const peopleJson = escapeJsonForScriptTag(
    JSON.stringify(
      people.map((p) => ({
        id: p.id,
        fullName: formatFullName(p),
        birthLastName: p.birthLastName,
        birth: formatFuzzyDate(p.birthDate),
        birthPlace: p.birthPlace,
        death: formatFuzzyDate(p.deathDate),
        deathPlace: p.deathPlace,
        note: p.note,
        biography: p.biography,
        avatar: avatarDataUrls[p.id] || '',
      }))
    )
  );

  const boundsJson = escapeJsonForScriptTag(JSON.stringify(layout.bounds));

  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;"/>
<title>${escapeHtml(meta.title)} — Офлайн-версия</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f4f6f9;color:#0f172a;overflow:hidden;height:100vh;display:flex;flex-direction:column}
header{height:52px;background:#fff;border-bottom:1px solid #e2e8f0;padding:0 16px;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:700;z-index:5}
header span{font-size:12px;font-weight:500;color:#64748b}
#vp{flex:1;position:relative;overflow:hidden;cursor:grab}
#world{position:absolute;left:0;top:0;transform-origin:0 0}
.card{position:absolute;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:10px;display:flex;align-items:center;gap:10px;box-shadow:0 1px 4px rgba(15,23,42,.06);cursor:pointer}
.card:hover{border-color:#1d4ed8;box-shadow:0 4px 12px rgba(29,78,216,.14)}
.av{width:52px;height:52px;border-radius:10px;border:1.5px solid #cbd5e1;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;background:#f8fafc;flex-shrink:0}
.av img{width:100%;height:100%;object-fit:cover}
.info{min-width:0}
.ln{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn{font-size:12px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dt{font-size:11px;color:#64748b;margin-top:3px;font-variant-numeric:tabular-nums}
#modal{position:fixed;right:16px;top:68px;bottom:16px;width:360px;max-width:92vw;background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 12px 32px rgba(15,23,42,.18);padding:18px;overflow-y:auto;display:none;z-index:10}
#modal h2{margin:0 0 8px;font-size:16px}
#modal p{font-size:13px;line-height:1.55;color:#334155;white-space:pre-wrap;margin:6px 0}
#modal hr{border:none;border-top:1px solid #e2e8f0;margin:12px 0}
#closeBtn{float:right;border:none;background:#f1f5f9;border-radius:8px;padding:4px 10px;cursor:pointer;font-weight:600}
</style>
</head>
<body>
<header><div>${escapeHtml(meta.title)}</div><span>Офлайн-версия · Колесо мыши — зум · Клик по карточке — биография</span></header>
<div id="vp">
  <div id="world">
    <svg width="1" height="1" style="overflow:visible;position:absolute;left:0;top:0;pointer-events:none">${linesSvg.join('')}</svg>
    ${cardsHtml}
  </div>
</div>
<div id="modal" role="dialog" aria-modal="true"><button id="closeBtn" aria-label="Закрыть">✕</button><div id="mBody"></div></div>
<script>
const PEOPLE = ${peopleJson};
const BOUNDS = ${boundsJson};
const vp = document.getElementById('vp');
const world = document.getElementById('world');
const modal = document.getElementById('modal');
const mBody = document.getElementById('mBody');
document.getElementById('closeBtn').onclick = () => { modal.style.display = 'none'; };

let s = Math.min(1, Math.min((window.innerWidth-80)/BOUNDS.width, (window.innerHeight-120)/BOUNDS.height));
let tx = window.innerWidth/2 - (BOUNDS.minX + BOUNDS.width/2)*s;
let ty = (window.innerHeight-52)/2 - (BOUNDS.minY + BOUNDS.height/2)*s;
const apply = () => { world.style.transform = 'translate3d('+tx+'px,'+ty+'px,0) scale('+s+')'; };
apply();

vp.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = vp.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  const f = e.deltaY < 0 ? 1.12 : 1/1.12;
  const ns = Math.max(0.2, Math.min(2.5, s*f));
  tx = mx - (mx - tx)/s * ns;
  ty = my - (my - ty)/s * ns;
  s = ns;
  apply();
}, { passive: false });

let drag = false, sx=0, sy=0, stx=0, sty=0;
vp.onmousedown = (e) => { if(e.target.closest('.card')) return; drag=true; sx=e.clientX; sy=e.clientY; stx=tx; sty=ty; };
window.onmousemove = (e) => { if(!drag) return; tx=stx+(e.clientX-sx); ty=sty+(e.clientY-sy); apply(); };
window.onmouseup = () => { drag = false; };

function addRow(parent, label, value) {
  if (!value) return;
  const p = document.createElement('p');
  const b = document.createElement('strong');
  b.textContent = label + ': ';
  p.appendChild(b);
  p.appendChild(document.createTextNode(value));
  parent.appendChild(p);
}

document.querySelectorAll('.card').forEach(el => {
  el.onclick = () => {
    const p = PEOPLE.find(x => x.id === el.dataset.id);
    if (!p) return;
    mBody.replaceChildren();
    if (p.avatar && /^data:image\\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.avatar)) {
      const img = document.createElement('img');
      img.src = p.avatar;
      img.alt = '';
      img.style.cssText = 'width:84px;height:84px;border-radius:12px;object-fit:cover;margin-bottom:10px;display:block';
      mBody.appendChild(img);
    }
    const h2 = document.createElement('h2');
    h2.textContent = p.fullName || '';
    mBody.appendChild(h2);
    addRow(mBody, 'Фамилия при рождении', p.birthLastName);
    addRow(mBody, 'Рождение', [p.birth, p.birthPlace].filter(Boolean).join(', '));
    addRow(mBody, 'Смерть', [p.death, p.deathPlace].filter(Boolean).join(', '));
    addRow(mBody, 'Примечание', p.note);
    if (p.biography) {
      mBody.appendChild(document.createElement('hr'));
      const bio = document.createElement('p');
      bio.textContent = p.biography;
      mBody.appendChild(bio);
    }
    modal.style.display = 'block';
  };
});
</script>
</body>
</html>`;

  triggerDownload(
    new Blob([html], { type: 'text/html;charset=utf-8' }),
    `drevo-offline-${dateStamp()}.html`
  );
}

export async function blobToSmallJpegDataUrl(blob: Blob, maxPx: number): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    canvas.width = maxPx;
    canvas.height = maxPx;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, maxPx, maxPx);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, maxPx, maxPx);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}
