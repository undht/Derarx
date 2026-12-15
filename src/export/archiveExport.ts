import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { db, createId } from '../db/database';
import type {
  ExportedTreePayload,
  Gender,
  LifeEvent,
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
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]/g, '_');
}

async function readAllState(): Promise<{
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
  const { meta, people, unions, events } = await readAllState();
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

/** 2. Export Full Family Archive ZIP (tree.json + photos/ + audio/ + documents/) */
export async function exportFullArchiveZip(
  onProgress?: (msg: string) => void
): Promise<void> {
  onProgress?.('Чтение локальной базы IndexedDB...');
  const { meta, people, unions, events, media } = await readAllState();

  const files: Record<string, Uint8Array> = {};
  const manifest: ExportedTreePayload['mediaManifest'] = [];

  for (let i = 0; i < media.length; i++) {
    const item = media[i];
    onProgress?.(`Упаковка файла ${i + 1} из ${media.length}: ${item.fileName}`);
    const folder =
      item.kind === 'photo' ? 'photos' : item.kind === 'audio' ? 'audio' : 'documents';
    const archivePath = `${folder}/${item.id}_${safeFileName(item.fileName)}`;
    const buf = new Uint8Array(await item.blob.arrayBuffer());
    files[archivePath] = buf;

    const { blob: _ignored, ...rest } = item;
    manifest.push({ ...rest, archivePath });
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
      `Персон: ${people.length}, Союзов: ${unions.length}, Медиафайлов: ${media.length}`,
      '',
      'Структура:',
      '  tree.json    — граф древа, биографии, события и расшифровки',
      '  photos/      — фотографии и портреты',
      '  audio/       — голосовые записи родственников',
      '  documents/   — сканы, призывные листы, свидетельства, текстовые документы',
      '',
      'Для восстановления загрузите этот .zip файл в разделе «Экспорт и печать -> Данные».',
    ].join('\n')
  );

  onProgress?.('Сжатие архива ZIP...');
  // Store media with level 0 (already compressed formats like jpg/mp3/pdf/webm) and compress JSON
  const zipped = zipSync(files, { level: 1 });
  triggerDownload(
    bytesToBlob(zipped, 'application/zip'),
    `drevo-full-archive-${dateStamp()}.zip`
  );
  onProgress?.('');
}

/** 3. Import JSON, Full Archive ZIP, or GEDCOM (.ged) */
export async function importArchiveFile(
  file: File,
  onProgress?: (msg: string) => void
): Promise<{ peopleCount: number; mediaCount: number }> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.ged')) {
    onProgress?.('Разбор файла GEDCOM...');
    const text = await file.text();
    return importGedcomText(text);
  }

  if (name.endsWith('.json')) {
    onProgress?.('Чтение JSON структуры...');
    const raw = await file.text();
    const data = JSON.parse(raw) as ExportedTreePayload;
    if (!Array.isArray(data.people) || !Array.isArray(data.unions)) {
      throw new Error('Некорректный формат JSON-файла древа.');
    }
    await restorePayloadToDb(data, []);
    return { peopleCount: data.people.length, mediaCount: 0 };
  }

  if (name.endsWith('.zip')) {
    onProgress?.('Распаковка полного архива ZIP...');
    const buf = new Uint8Array(await file.arrayBuffer());
    const entries = unzipSync(buf);
    const treeBytes = entries['tree.json'];
    if (!treeBytes) {
      throw new Error('Внутри ZIP-архива не найден файл tree.json.');
    }
    const data = JSON.parse(strFromU8(treeBytes)) as ExportedTreePayload;
    const restoredMedia: MediaItem[] = [];

    const manifest = data.mediaManifest ?? [];
    for (let i = 0; i < manifest.length; i++) {
      const m = manifest[i];
      onProgress?.(`Восстановление файла ${i + 1} из ${manifest.length}...`);
      if (m.archivePath && entries[m.archivePath]) {
        const { archivePath: _ap, ...metaOnly } = m;
        restoredMedia.push({
          ...metaOnly,
          blob: bytesToBlob(entries[m.archivePath], m.mimeType || 'application/octet-stream'),
        });
      }
    }

    await restorePayloadToDb(data, restoredMedia);
    onProgress?.('');
    return { peopleCount: data.people.length, mediaCount: restoredMedia.length };
  }

  throw new Error('Поддерживаются файлы .json, .zip (полный архив) и .ged (GEDCOM).');
}

async function restorePayloadToDb(
  data: ExportedTreePayload,
  mediaItems: MediaItem[]
): Promise<void> {
  await db.transaction('rw', db.people, db.unions, db.events, db.media, db.meta, async () => {
    await db.people.clear();
    await db.unions.clear();
    await db.events.clear();
    await db.media.clear();

    if (data.people.length > 0) await db.people.bulkPut(data.people);
    if (data.unions.length > 0) await db.unions.bulkPut(data.unions);
    if (data.events && data.events.length > 0) await db.events.bulkPut(data.events);
    if (mediaItems.length > 0) await db.media.bulkPut(mediaItems);
    await db.meta.put({
      id: 'main',
      title: data.meta?.title || 'Семейное древо',
      focalPersonId: data.meta?.focalPersonId ?? data.people[0]?.id,
      updatedAt: Date.now(),
    });
  });
}

/** 4. Export GEDCOM 5.5.1 (UTF-8) */
export async function exportGedcom(): Promise<void> {
  const { people, unions } = await readAllState();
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

  const monthsGed = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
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
    const pMap = new Map(people.map((p) => [p.id, p]));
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

      if (tag === 'INDI' && xref) {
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
      } else if (tag === 'FAM' && xref) {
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
            currentPerson.firstName = givenParts[0] || 'Без имени';
            currentPerson.patronymic = givenParts.slice(1).join(' ');
            currentPerson.lastName = slashMatch[2].trim();
          } else {
            currentPerson.firstName = val || 'Без имени';
          }
        } else if (tag === 'SEX') {
          const g: Gender = val === 'M' ? 'M' : val === 'F' ? 'F' : 'U';
          currentPerson.gender = g;
        } else if (tag === 'DEAT') {
          currentPerson.isLiving = false;
        } else if (tag === 'NOTE') {
          currentPerson.biography = val;
        }
      } else if (level === 2) {
        if (subTag === 'BIRT' && tag === 'DATE') {
          const year = extractYear(val);
          if (year) currentPerson.birthDate = { qualifier: 'exact', year };
        } else if (subTag === 'BIRT' && tag === 'PLAC') {
          currentPerson.birthPlace = val;
        } else if (subTag === 'DEAT' && tag === 'DATE') {
          const year = extractYear(val);
          if (year) currentPerson.deathDate = { qualifier: 'exact', year };
        } else if (subTag === 'DEAT' && tag === 'PLAC') {
          currentPerson.deathPlace = val;
        } else if (subTag === 'NOTE' && (tag === 'CONT' || tag === 'CONC')) {
          currentPerson.biography += (tag === 'CONT' ? '\n' : '') + val;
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

  await restorePayloadToDb(
    {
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
    },
    []
  );

  return { peopleCount: people.length, mediaCount: 0 };
}

/** 5. Export UTF-8 CSV table (compatible with Excel & LibreOffice) */
export async function exportPeopleCsv(): Promise<void> {
  const { people } = await readAllState();
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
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
      .map(esc)
      .join(';')
  );
  // UTF-8 BOM + semicolon separator for Russian Excel
  const csv = '\uFEFF' + [header.map(esc).join(';'), ...rows].join('\r\n');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `drevo-spisok-${dateStamp()}.csv`);
}

/** 6. Export Standalone Read-Only Offline HTML Viewer */
export async function exportOfflineHtmlViewer(layout: LayoutResult): Promise<void> {
  const { meta, people, media } = await readAllState();
  const mediaById = new Map(media.map((m) => [m.id, m]));

  // Inline thumbnails as small data URLs so the single HTML file works with zero internet
  const avatarDataUrls: Record<string, string> = {};
  for (const p of people) {
    if (!p.avatarMediaId) continue;
    const item = mediaById.get(p.avatarMediaId);
    if (!item) continue;
    try {
      avatarDataUrls[p.id] = await blobToSmallJpegDataUrl(item.blob, 160);
    } catch {
      // skip
    }
  }

  const escHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const linesSvg: string[] = [];
  for (const u of layout.unions) {
    const partnerCards = u.partnerIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const childCards = u.childIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const stroke = u.type === 'divorced' ? '#f43f5e' : u.isLongDistance ? '#8b5cf6' : '#3b82f6';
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
          `<line x1="${px}" y1="${py}" x2="${u.x}" y2="${u.y}" stroke="${stroke}" stroke-width="2"${dash}/>`
        );
      } else {
        const cy = Math.max(py, u.y) + 20;
        linesSvg.push(
          `<path d="M ${px} ${py} C ${px} ${cy}, ${u.x} ${cy}, ${u.x} ${u.y}" fill="none" stroke="${stroke}" stroke-width="2"${dash}/>`
        );
      }
    }

    if (childCards.length > 0) {
      const minChildY = Math.min(...childCards.map((c) => c.y));
      const busY = Math.max(u.y + 18, minChildY - 34);
      linesSvg.push(
        `<line x1="${u.x}" y1="${u.y}" x2="${u.x}" y2="${busY}" stroke="#94a3b8" stroke-width="2"/>`
      );
      for (const cc of childCards) {
        const cx = cc.x + CARD_WIDTH / 2;
        linesSvg.push(
          `<path d="M ${u.x} ${busY} L ${cx} ${busY} L ${cx} ${cc.y}" fill="none" stroke="#94a3b8" stroke-width="2"/>`
        );
      }
    }
  }

  const cardsHtml = layout.cards
    .map((c) => {
      const p = c.person;
      const img = avatarDataUrls[p.id];
      const border = p.gender === 'M' ? '#60a5fa' : p.gender === 'F' ? '#fda4af' : '#cbd5e1';
      return `<div class="card" data-id="${escHtml(p.id)}" style="left:${c.x}px;top:${c.y}px;width:${c.width}px;height:${c.height}px">
        <div class="av" style="border-color:${border}">${
          img ? `<img src="${img}" alt=""/>` : escHtml(getInitials(p))
        }</div>
        <div class="info">
          <div class="ln">${escHtml(p.lastName || '—')}</div>
          <div class="fn">${escHtml([p.firstName, p.patronymic].filter(Boolean).join(' '))}</div>
          <div class="dt">${escHtml(formatLifespan(p))}</div>
        </div>
      </div>`;
    })
    .join('\n');

  const peopleJson = JSON.stringify(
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
  ).replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escHtml(meta.title)} — Офлайн-версия</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#eef3f8;color:#0f172a;overflow:hidden;height:100vh;display:flex;flex-direction:column}
header{height:52px;background:#fff;border-bottom:1px solid #e2e8f0;padding:0 16px;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:700;z-index:5}
header span{font-size:12px;font-weight:500;color:#64748b}
#vp{flex:1;position:relative;overflow:hidden;cursor:grab}
#world{position:absolute;left:0;top:0;transform-origin:0 0}
.card{position:absolute;background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:10px;display:flex;align-items:center;gap:10px;box-shadow:0 2px 6px rgba(15,23,42,.06);cursor:pointer}
.card:hover{border-color:#2563eb;box-shadow:0 4px 12px rgba(37,99,235,.15)}
.av{width:54px;height:54px;border-radius:12px;border:2px solid #cbd5e1;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;background:#f8fafc;flex-shrink:0}
.av img{width:100%;height:100%;object-fit:cover}
.info{min-width:0}
.ln{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fn{font-size:12px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dt{font-size:11px;color:#64748b;margin-top:3px}
#modal{position:fixed;right:16px;top:68px;bottom:16px;width:360px;max-width:92vw;background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 12px 32px rgba(15,23,42,.18);padding:18px;overflow-y:auto;display:none;z-index:10}
#modal h2{margin:0 0 8px;font-size:16px}
#modal p{font-size:13px;line-height:1.5;color:#334155;white-space:pre-wrap}
#closeBtn{float:right;border:none;background:#f1f5f9;border-radius:8px;padding:4px 10px;cursor:pointer;font-weight:600}
</style>
</head>
<body>
<header><div>${escHtml(meta.title)}</div><span>Офлайн-версия · Колесо мыши — зум · Клик по карточке — биография</span></header>
<div id="vp">
  <div id="world">
    <svg width="1" height="1" style="overflow:visible;position:absolute;left:0;top:0;pointer-events:none">${linesSvg.join('')}</svg>
    ${cardsHtml}
  </div>
</div>
<div id="modal"><button id="closeBtn">✕</button><div id="mBody"></div></div>
<script>
const PEOPLE = ${peopleJson};
const BOUNDS = ${JSON.stringify(layout.bounds)};
const vp = document.getElementById('vp');
const world = document.getElementById('world');
const modal = document.getElementById('modal');
const mBody = document.getElementById('mBody');
document.getElementById('closeBtn').onclick = () => modal.style.display = 'none';

let s = Math.min(1, Math.min((window.innerWidth-80)/BOUNDS.width, (window.innerHeight-120)/BOUNDS.height));
let tx = window.innerWidth/2 - (BOUNDS.minX + BOUNDS.width/2)*s;
let ty = (window.innerHeight-52)/2 - (BOUNDS.minY + BOUNDS.height/2)*s;
const apply = () => world.style.transform = 'translate('+tx+'px,'+ty+'px) scale('+s+')';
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
window.onmouseup = () => drag = false;

document.querySelectorAll('.card').forEach(el => {
  el.onclick = () => {
    const p = PEOPLE.find(x => x.id === el.dataset.id);
    if (!p) return;
    mBody.innerHTML =
      (p.avatar ? '<img src="'+p.avatar+'" style="width:84px;height:84px;border-radius:14px;object-fit:cover;margin-bottom:10px"/>' : '') +
      '<h2>'+p.fullName+'</h2>' +
      (p.birthLastName ? '<p><b>Фамилия при рождении:</b> '+p.birthLastName+'</p>' : '') +
      (p.birth || p.birthPlace ? '<p><b>Рождение:</b> '+[p.birth, p.birthPlace].filter(Boolean).join(', ')+'</p>' : '') +
      (p.death || p.deathPlace ? '<p><b>Смерть:</b> '+[p.death, p.deathPlace].filter(Boolean).join(', ')+'</p>' : '') +
      (p.note ? '<p><b>Примечание:</b> '+p.note+'</p>' : '') +
      (p.biography ? '<hr style="border:none;border-top:1px solid #e2e8f0"/><p>'+p.biography+'</p>' : '');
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
    // Center-crop square portrait for crisp circular/rounded avatars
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
