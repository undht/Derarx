import { jsPDF } from 'jspdf';
import type { MediaItem, Person } from '../types/family';
import { CARD_HEIGHT, CARD_WIDTH, type LayoutResult } from '../engine/layout';
import { formatLifespan, getInitials } from '../engine/formatters';
import { blobToSmallJpegDataUrl, triggerDownload } from './archiveExport';

export type PdfPreset = 'A3' | 'A2' | 'PLOTTER';

export interface PdfExportOptions {
  preset: PdfPreset;
  title: string;
  hideLivingDetails: boolean;
  showPhotos: boolean;
  onProgress?: (msg: string) => void;
}

let cachedFonts: { regular: string; bold: string } | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function loadInterFonts(): Promise<{ regular: string; bold: string }> {
  if (cachedFonts) return cachedFonts;
  const [regRes, boldRes] = await Promise.all([
    fetch('/fonts/Inter-Regular.ttf'),
    fetch('/fonts/Inter-Bold.ttf'),
  ]);
  if (!regRes.ok || !boldRes.ok) {
    throw new Error('Не удалось загрузить файлы шрифта Inter из /fonts/.');
  }
  const [regBuf, boldBuf] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()]);
  cachedFonts = {
    regular: arrayBufferToBase64(regBuf),
    bold: arrayBufferToBase64(boldBuf),
  };
  return cachedFonts;
}

function truncateText(doc: jsPDF, text: string, maxWidthMm: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidthMm) return text;
  let cut = text;
  while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > maxWidthMm) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

/**
 * Generates a TRUE VECTOR PDF with embedded Cyrillic Inter fonts and 300-DPI portrait crops.
 * Readable at A3, A2, and unlimited Plotter scale.
 */
export async function exportTreeToVectorPdf(
  layout: LayoutResult,
  mediaItems: MediaItem[],
  options: PdfExportOptions
): Promise<void> {
  if (layout.cards.length === 0) {
    throw new Error('В древе нет видимых персон для экспорта.');
  }

  options.onProgress?.('Загрузка шрифта Inter (кириллица)...');
  const fonts = await loadInterFonts();

  const mediaById = new Map(mediaItems.map((m) => [m.id, m]));
  const avatars = new Map<string, string>();

  if (options.showPhotos) {
    options.onProgress?.('Подготовка портретов (300 DPI)...');
    for (const c of layout.cards) {
      const p = c.person;
      if (options.hideLivingDetails && p.isLiving) continue;
      if (!p.avatarMediaId) continue;
      const m = mediaById.get(p.avatarMediaId);
      if (!m) continue;
      try {
        // 320px square crop -> razor sharp at ~18-24mm physical print size
        avatars.set(p.id, await blobToSmallJpegDataUrl(m.blob, 320));
      } catch {
        // fallback to initials
      }
    }
  }

  options.onProgress?.('Отрисовка векторного PDF...');

  const margin = 16; // mm
  const headerH = 16; // mm
  const footerH = 8; // mm

  let pageW: number;
  let pageH: number;

  if (options.preset === 'A3') {
    pageW = 420;
    pageH = 297;
  } else if (options.preset === 'A2') {
    pageW = 594;
    pageH = 420;
  } else {
    // Plotter 1:1 physical print scale (~64mm wide cards so every name & photo is crystal clear)
    const mmPerPx = 64 / CARD_WIDTH;
    pageW = Math.max(420, Math.min(4800, layout.bounds.width * mmPerPx + margin * 2));
    pageH = Math.max(297, Math.min(3200, layout.bounds.height * mmPerPx + margin * 2 + headerH + footerH));
  }

  // Flip A3/A2 to portrait automatically if tree is taller than wide
  if (options.preset !== 'PLOTTER' && layout.bounds.height > layout.bounds.width * 1.15) {
    const tmp = pageW;
    pageW = pageH;
    pageH = tmp;
  }

  const doc = new jsPDF({
    orientation: pageW >= pageH ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageW, pageH],
    compress: true,
  });

  doc.addFileToVFS('Inter-Regular.ttf', fonts.regular);
  doc.addFileToVFS('Inter-Bold.ttf', fonts.bold);
  doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
  doc.addFont('Inter-Bold.ttf', 'Inter', 'bold');

  // Soft archival background
  doc.setFillColor(246, 249, 252);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Header title
  doc.setFont('Inter', 'bold');
  doc.setFontSize(options.preset === 'A3' ? 15 : 20);
  doc.setTextColor(15, 23, 42);
  doc.text(options.title || 'Семейное древо', margin, margin + 6);

  doc.setFont('Inter', 'normal');
  doc.setFontSize(options.preset === 'A3' ? 8.5 : 10);
  doc.setTextColor(100, 116, 139);
  const subtitle = `Персон на схеме: ${layout.cards.length} · Сформировано: ${new Date().toLocaleDateString('ru-RU')}${
    options.hideLivingDetails ? ' · Режим приватности' : ''
  }`;
  doc.text(subtitle, pageW - margin, margin + 6, { align: 'right' });

  // Fit world bounds into printable area
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - headerH - footerH;
  const scale = Math.min(availW / layout.bounds.width, availH / layout.bounds.height);
  const usedW = layout.bounds.width * scale;
  const usedH = layout.bounds.height * scale;
  const offsetX = margin + (availW - usedW) / 2 - layout.bounds.minX * scale;
  const offsetY = margin + headerH + (availH - usedH) / 2 - layout.bounds.minY * scale;

  const toX = (wx: number) => offsetX + wx * scale;
  const toY = (wy: number) => offsetY + wy * scale;

  // 1. Draw Vector Union & Child Edges
  const lineW = Math.max(0.25, Math.min(0.85, 2.0 * scale));
  doc.setLineWidth(lineW);

  for (const u of layout.unions) {
    const partnerCards = u.partnerIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const childCards = u.childIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    if (u.type === 'divorced') doc.setDrawColor(244, 63, 94);
    else if (u.isLongDistance) doc.setDrawColor(139, 92, 246);
    else doc.setDrawColor(59, 130, 246);

    if (u.type === 'civil' || u.type === 'divorced') {
      doc.setLineDashPattern([2, 1.5], 0);
    } else {
      doc.setLineDashPattern([], 0);
    }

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
        doc.line(toX(px), toY(py), toX(u.x), toY(u.y));
      } else {
        const midY = Math.max(py, u.y) + 14;
        doc.line(toX(px), toY(py), toX(px), toY(midY));
        doc.line(toX(px), toY(midY), toX(u.x), toY(midY));
        doc.line(toX(u.x), toY(midY), toX(u.x), toY(u.y));
      }
    }

    // Children bus lines
    doc.setLineDashPattern([], 0);
    doc.setDrawColor(148, 163, 184);
    if (childCards.length > 0) {
      const minChildY = Math.min(...childCards.map((c) => c.y));
      const busY = Math.max(u.y + 18, minChildY - 34);
      doc.line(toX(u.x), toY(u.y), toX(u.x), toY(busY));
      for (const cc of childCards) {
        const cx = cc.x + CARD_WIDTH / 2;
        doc.line(toX(u.x), toY(busY), toX(cx), toY(busY));
        doc.line(toX(cx), toY(busY), toX(cx), toY(cc.y));
      }
    }

    // Union dot
    if (partnerCards.length >= 2) {
      doc.setFillColor(255, 255, 255);
      if (u.type === 'divorced') doc.setDrawColor(244, 63, 94);
      else if (u.isLongDistance) doc.setDrawColor(139, 92, 246);
      else doc.setDrawColor(59, 130, 246);
      doc.circle(toX(u.x), toY(u.y), Math.max(0.8, 4.5 * scale), 'FD');
    }
  }

  // 2. Draw Vector Person Cards
  const cardW = CARD_WIDTH * scale;
  const cardH = CARD_HEIGHT * scale;
  const radius = Math.max(1.2, 12 * scale);

  // Font sizes scaled proportionally to physical card size (kept clean & legible)
  const fsLast = Math.max(4.5, Math.min(12.5, cardH * 0.25));
  const fsFirst = Math.max(4.0, Math.min(10.5, cardH * 0.21));
  const fsMeta = Math.max(3.6, Math.min(9.0, cardH * 0.175));

  for (const c of layout.cards) {
    const p: Person = c.person;
    const x = toX(c.x);
    const y = toY(c.y);

    // Card fill & gender border
    if (p.isLiving) doc.setFillColor(255, 255, 255);
    else doc.setFillColor(248, 250, 252);

    if (p.gender === 'M') doc.setDrawColor(96, 165, 250);
    else if (p.gender === 'F') doc.setDrawColor(251, 113, 133);
    else doc.setDrawColor(203, 213, 225);

    doc.setLineWidth(Math.max(0.25, 1.4 * scale));
    doc.roundedRect(x, y, cardW, cardH, radius, radius, 'FD');

    const pad = cardH * 0.12;
    let textX = x + pad;
    let textW = cardW - pad * 2;

    if (options.showPhotos) {
      const avSize = cardH - pad * 2;
      const avUrl = avatars.get(p.id);
      if (avUrl) {
        doc.addImage(avUrl, 'JPEG', x + pad, y + pad, avSize, avSize);
      } else {
        if (p.gender === 'M') doc.setFillColor(239, 246, 255);
        else if (p.gender === 'F') doc.setFillColor(255, 241, 242);
        else doc.setFillColor(241, 245, 249);
        doc.roundedRect(x + pad, y + pad, avSize, avSize, radius * 0.6, radius * 0.6, 'F');
        doc.setFont('Inter', 'bold');
        doc.setFontSize(fsLast);
        doc.setTextColor(71, 85, 105);
        doc.text(getInitials(p), x + pad + avSize / 2, y + cardH / 2 + fsLast * 0.13, {
          align: 'center',
        });
      }
      textX = x + pad + avSize + pad * 0.85;
      textW = cardW - (avSize + pad * 2.85);
    }

    // Last name (Bold)
    doc.setFont('Inter', 'bold');
    doc.setFontSize(fsLast);
    doc.setTextColor(15, 23, 42);
    const line1 = truncateText(doc, p.lastName || p.firstName || 'Без имени', textW);
    doc.text(line1, textX, y + cardH * 0.34);

    // First name + Patronymic
    doc.setFont('Inter', 'normal');
    doc.setFontSize(fsFirst);
    doc.setTextColor(51, 65, 85);
    const given = p.lastName ? [p.firstName, p.patronymic].filter(Boolean).join(' ') : p.patronymic;
    if (given) {
      doc.text(truncateText(doc, given, textW), textX, y + cardH * 0.59);
    }

    // Lifespan / Place
    doc.setFontSize(fsMeta);
    doc.setTextColor(100, 116, 139);
    const lifespan =
      options.hideLivingDetails && p.isLiving
        ? 'Жив(а)'
        : [formatLifespan(p), p.birthPlace].filter(Boolean).join(' · ');
    if (lifespan) {
      doc.text(truncateText(doc, lifespan, textW), textX, y + cardH * 0.82);
    }
  }

  // Footer
  doc.setFont('Inter', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Древо Архив · Формат: ${options.preset} (${Math.round(pageW)}×${Math.round(pageH)} мм) · Векторная печать`,
    margin,
    pageH - 6
  );

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`drevo-${options.preset.toLowerCase()}-${stamp}.pdf`);
  options.onProgress?.('');
}

/** Exports clean scalable SVG file for Inkscape / Illustrator / Poster printing */
export function exportTreeToSvg(layout: LayoutResult, title: string): void {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const { minX, minY, width, height } = layout.bounds;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}" style="background:#eef3f8;font-family:Inter,sans-serif">`,
    `<title>${esc(title)}</title>`,
  ];

  for (const u of layout.unions) {
    const partnerCards = u.partnerIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const childCards = u.childIds
      .map((id) => layout.cardMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    const stroke = u.type === 'divorced' ? '#f43f5e' : u.isLongDistance ? '#8b5cf6' : '#3b82f6';

    for (const pc of partnerCards) {
      const px = pc.x + CARD_WIDTH / 2;
      const py = pc.y + CARD_HEIGHT / 2;
      parts.push(`<line x1="${px}" y1="${py}" x2="${u.x}" y2="${u.y}" stroke="${stroke}" stroke-width="2"/>`);
    }
    if (childCards.length > 0) {
      const minChildY = Math.min(...childCards.map((c) => c.y));
      const busY = Math.max(u.y + 18, minChildY - 34);
      parts.push(`<line x1="${u.x}" y1="${u.y}" x2="${u.x}" y2="${busY}" stroke="#94a3b8" stroke-width="2"/>`);
      for (const cc of childCards) {
        const cx = cc.x + CARD_WIDTH / 2;
        parts.push(`<path d="M ${u.x} ${busY} L ${cx} ${busY} L ${cx} ${cc.y}" fill="none" stroke="#94a3b8" stroke-width="2"/>`);
      }
    }
  }

  for (const c of layout.cards) {
    const p = c.person;
    const stroke = p.gender === 'M' ? '#60a5fa' : p.gender === 'F' ? '#fb7185' : '#cbd5e1';
    parts.push(
      `<g transform="translate(${c.x},${c.y})">`,
      `<rect width="${c.width}" height="${c.height}" rx="14" fill="#ffffff" stroke="${stroke}" stroke-width="1.8"/>`,
      `<text x="14" y="34" font-size="13" font-weight="700" fill="#0f172a">${esc(p.lastName || '—')}</text>`,
      `<text x="14" y="54" font-size="12" fill="#334155">${esc([p.firstName, p.patronymic].filter(Boolean).join(' '))}</text>`,
      `<text x="14" y="76" font-size="11" fill="#64748b">${esc(formatLifespan(p))}</text>`,
      `</g>`
    );
  }

  parts.push('</svg>');
  const blob = new Blob([parts.join('\n')], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `drevo-${new Date().toISOString().slice(0, 10)}.svg`);
}
