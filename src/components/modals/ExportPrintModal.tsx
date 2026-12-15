import { useMemo, useState } from 'react';
import {
  X,
  FileDown,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  Globe,
  Upload,
  Printer,
  BarChart3,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  HardDrive,
} from 'lucide-react';
import type { LifeEvent, MediaItem, Person, Union } from '../../types/family';
import type { LayoutResult } from '../../engine/layout';
import { formatBytes } from '../../engine/formatters';
import {
  exportFullArchiveZip,
  exportGedcom,
  exportOfflineHtmlViewer,
  exportPeopleCsv,
  exportStructureJson,
  importArchiveFile,
} from '../../export/archiveExport';
import { exportTreeToSvg, exportTreeToVectorPdf, type PdfPreset } from '../../export/pdfExport';

interface ExportPrintModalProps {
  layout: LayoutResult;
  people: Person[];
  unions: Union[];
  events: LifeEvent[];
  mediaItems: MediaItem[];
  treeTitle: string;
  onClose: () => void;
  onImported: () => void;
}

type TabKey = 'tree' | 'data' | 'reports';

export function ExportPrintModal({
  layout,
  people,
  unions,
  events,
  mediaItems,
  treeTitle,
  onClose,
  onImported,
}: ExportPrintModalProps) {
  const [tab, setTab] = useState<TabKey>('tree');
  const [hideLivingDetails, setHideLivingDetails] = useState(false);
  const [showPhotosInPdf, setShowPhotosInPdf] = useState(true);
  const [busyMsg, setBusyMsg] = useState('');
  const [statusOk, setStatusOk] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const runAction = async (fn: () => Promise<void>, successText: string) => {
    setErrorMsg('');
    setStatusOk('');
    try {
      await fn();
      setStatusOk(successText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Произошла ошибка при операции.');
    } finally {
      setBusyMsg('');
    }
  };

  const handlePdf = (preset: PdfPreset) =>
    runAction(
      () =>
        exportTreeToVectorPdf(layout, mediaItems, {
          preset,
          title: treeTitle,
          hideLivingDetails,
          showPhotos: showPhotosInPdf,
          onProgress: setBusyMsg,
        }),
      `Векторный PDF (${preset}) успешно сохранён.`
    );

  const handleImport = async (file?: File) => {
    if (!file) return;
    if (
      people.length > 1 &&
      !window.confirm(
        'Импорт заменит текущее древо в локальном кэше браузера. Продолжить?'
      )
    ) {
      return;
    }
    await runAction(async () => {
      const res = await importArchiveFile(file, setBusyMsg);
      onImported();
      setStatusOk(
        `Импорт завершён: ${res.peopleCount} персон, ${res.mediaCount} медиафайлов.`
      );
    }, '');
  };

  // Dashboard analytics computed 100% locally
  const stats = useMemo(() => {
    const living = people.filter((p) => p.isLiving).length;
    const deceased = people.length - living;
    const totalMediaBytes = mediaItems.reduce((sum, m) => sum + m.size, 0);
    const photos = mediaItems.filter((m) => m.kind === 'photo').length;
    const audio = mediaItems.filter((m) => m.kind === 'audio').length;
    const docs = mediaItems.filter((m) => m.kind === 'document').length;

    const missingBirth = people.filter((p) => !p.birthDate?.year).length;
    const missingPhoto = people.filter((p) => !p.avatarMediaId).length;
    const multiSpousePeople = people.filter(
      (p) => unions.filter((u) => u.partnerIds.includes(p.id)).length >= 2
    ).length;

    const surnameCount = new Map<string, number>();
    for (const p of people) {
      const ln = p.lastName.trim();
      if (ln) surnameCount.set(ln, (surnameCount.get(ln) ?? 0) + 1);
    }
    const topSurnames = [...surnameCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const gens = new Set(layout.cards.map((c) => c.generation)).size;

    return {
      living,
      deceased,
      totalMediaBytes,
      photos,
      audio,
      docs,
      missingBirth,
      missingPhoto,
      multiSpousePeople,
      topSurnames,
      gens,
    };
  }, [people, unions, mediaItems, layout.cards]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Экспорт и печать</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              100% в браузере — ваши файлы не покидают устройство
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pill Tabs (matching screenshots) */}
        <div className="px-6 pt-4 pb-2 flex gap-2">
          {(
            [
              ['tree', 'Древо и PDF'],
              ['data', 'Данные и архив'],
              ['reports', 'Отчёты и дашборд'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setStatusOk('');
                setErrorMsg('');
              }}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition ${
                tab === k
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Status / Progress Banners */}
        {(busyMsg || statusOk || errorMsg) && (
          <div className="px-6 pt-2">
            {busyMsg && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs font-medium text-blue-800">
                {busyMsg}
              </div>
            )}
            {statusOk && !busyMsg && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {statusOk}
              </div>
            )}
            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {errorMsg}
              </div>
            )}
          </div>
        )}

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-3">
          {tab === 'tree' && (
            <>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPhotosInPdf}
                    onChange={(e) => setShowPhotosInPdf(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                  Включать фото портретов (300 DPI)
                </label>
                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideLivingDetails}
                    onChange={(e) => setHideLivingDetails(e.target.checked)}
                    className="accent-blue-600 w-4 h-4"
                  />
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Скрыть даты/фото живых
                </label>
              </div>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => handlePdf('A3')}
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Printer className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">PDF для печати — Формат A3</div>
                  <div className="text-xs text-slate-500">
                    420×297 мм · Векторный шрифт Inter и чёткие портреты
                  </div>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                  Бесплатно
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => handlePdf('A2')}
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Printer className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">PDF для печати — Формат A2</div>
                  <div className="text-xs text-slate-500">
                    594×420 мм · Идеально для настенного постера с крупными именами
                  </div>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700">
                  Постер
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => handlePdf('PLOTTER')}
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
                  <FileDown className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">PDF: версия для плоттера (1:1)</div>
                  <div className="text-xs text-slate-500">
                    Размер листа подстраивается под древо — читаемо даже при 100+ персонах
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  runAction(async () => {
                    exportTreeToSvg(layout, treeTitle);
                  }, 'Векторный SVG успешно скачан.')
                }
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <FileDown className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">Векторный SVG</div>
                  <div className="text-xs text-slate-500">
                    Для типографии, Figma, Inkscape и презентаций без потери качества
                  </div>
                </div>
              </button>
            </>
          )}

          {tab === 'data' && (
            <>
              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() =>
                  runAction(
                    () => exportStructureJson(),
                    'Структура древа (.json) сохранена.'
                  )
                }
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">
                    Экспорт только структуры (.JSON)
                  </div>
                  <div className="text-xs text-slate-500">
                    Только граф, ФИО, даты, биографии и события — лёгкий файл для быстрой отправки
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() =>
                  runAction(
                    () => exportFullArchiveZip(setBusyMsg),
                    'Полный семейный архив (.zip) успешно создан.'
                  )
                }
                className="w-full text-left p-4 rounded-2xl border-2 border-blue-200 bg-blue-50/40 hover:bg-blue-50 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <FileArchive className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">
                    Полный семейный архив (.ZIP)
                  </div>
                  <div className="text-xs text-slate-600">
                    Древо + все фото, голосовые записи и документы ({mediaItems.length} файлов ·{' '}
                    {formatBytes(stats.totalMediaBytes)})
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() =>
                  runAction(
                    () => exportOfflineHtmlViewer(layout),
                    'Автономная офлайн-версия (.html) сохранена.'
                  )
                }
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">Офлайн-версия древа (.HTML)</div>
                  <div className="text-xs text-slate-500">
                    Один файл для просмотра на флешке без интернета и без риска случайных правок
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  runAction(() => exportGedcom(), 'Резервная копия GEDCOM (.ged) сохранена.')
                }
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <FileDown className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">Экспорт GEDCOM (.GED)</div>
                  <div className="text-xs text-slate-500">
                    Международный стандарт 5.5.1 для переноса в другие программы генеалогии
                  </div>
                </div>
              </button>

              {/* Import Box */}
              <div className="pt-2 border-t border-slate-100">
                <label className="w-full cursor-pointer p-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/30 flex items-center justify-between gap-3 transition">
                  <div className="flex items-center gap-3">
                    <Upload className="w-5 h-5 text-blue-600 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        Импортировать древо или архив
                      </div>
                      <div className="text-xs text-slate-500">
                        Выберите файл .json (структура), .zip (полный архив) или .ged (GEDCOM)
                      </div>
                    </div>
                  </div>
                  <span className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold shrink-0">
                    Выбрать файл
                  </span>
                  <input
                    type="file"
                    accept=".json,.zip,.ged"
                    className="hidden"
                    onChange={(e) => {
                      handleImport(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </>
          )}

          {tab === 'reports' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-xs text-slate-500">Всего персон</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">{people.length}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Живых: {stats.living} · Память: {stats.deceased}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-xs text-slate-500">Поколений / Союзов</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {stats.gens} / {unions.length}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Событий: {events.length} · Повтор. браков: {stats.multiSpousePeople}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-xs text-slate-500 flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5" /> Локальный кэш
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {formatBytes(stats.totalMediaBytes)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Фото: {stats.photos} · Аудио: {stats.audio} · Док.: {stats.docs}
                  </div>
                </div>
              </div>

              {stats.topSurnames.length > 0 && (
                <div className="rounded-2xl border border-slate-200 p-4 space-y-2">
                  <div className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
                    Частые фамилии в древе
                  </div>
                  <div className="space-y-1.5">
                    {stats.topSurnames.map(([name, cnt]) => (
                      <div key={name} className="flex items-center gap-2 text-xs">
                        <span className="w-32 truncate font-medium text-slate-700">{name}</span>
                        <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-blue-500 rounded-full"
                            style={{ width: `${Math.round((cnt / people.length) * 100)}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-semibold text-slate-600">{cnt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-1.5 text-xs text-amber-950">
                <div className="font-bold">Задачи для пополнения архива:</div>
                <div>• Не указан год рождения: <b>{stats.missingBirth}</b> чел.</div>
                <div>• Отсутствует фотография: <b>{stats.missingPhoto}</b> чел.</div>
              </div>

              <button
                type="button"
                onClick={() =>
                  runAction(() => exportPeopleCsv(), 'Таблица CSV (Excel) успешно скачана.')
                }
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 flex items-center gap-3.5 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-slate-900">
                    Скачать список персон (CSV для Excel)
                  </div>
                  <div className="text-xs text-slate-500">
                    ФИО, девичья фамилия, даты, места рождения и примечания в кодировке UTF-8
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
