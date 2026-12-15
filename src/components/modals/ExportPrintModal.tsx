import { useEffect, useMemo, useState } from 'react';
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
import { ConfirmDialog } from '../ui/ConfirmDialog';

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
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingImportFile) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pendingImportFile]);

  const runAction = async (fn: () => Promise<string | void>, fallbackSuccess?: string) => {
    setErrorMsg('');
    setStatusOk('');
    try {
      const msg = await fn();
      if (msg || fallbackSuccess) {
        setStatusOk(msg || fallbackSuccess || '');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Произошла ошибка при операции.');
    } finally {
      setBusyMsg('');
    }
  };

  const handlePdf = (preset: PdfPreset) =>
    runAction(
      () =>
        exportTreeToVectorPdf(layout, {
          preset,
          title: treeTitle,
          hideLivingDetails,
          showPhotos: showPhotosInPdf,
          onProgress: setBusyMsg,
        }),
      `Векторный PDF (${preset}) успешно сохранён.`
    );

  const executeImport = async (file: File) => {
    await runAction(async () => {
      const res = await importArchiveFile(file, setBusyMsg);
      onImported();
      return `Импорт завершён: ${res.peopleCount} персон, ${res.mediaCount} медиафайлов.`;
    });
  };

  const handleSelectImport = (file?: File) => {
    if (!file) return;
    if (people.length > 1) {
      setPendingImportFile(file);
    } else {
      executeImport(file);
    }
  };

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

  const cardBtnCls =
    'w-full text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/30 dark:hover:bg-blue-950/30 flex items-center gap-3.5 transition-colors';

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-modal-title"
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full overflow-hidden flex flex-col max-h-[88vh]"
        >
          {/* Header */}
          <div className="px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2
                id="export-modal-title"
                className="text-lg font-bold text-slate-900 dark:text-slate-100"
              >
                Экспорт, печать и архив
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Обработка выполняется локально на устройстве без передачи в сеть
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно экспорта"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Segmented Tabs */}
          <div className="px-6 pt-4 pb-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(
                [
                  ['tree', 'Древо и PDF'],
                  ['data', 'Данные и архив'],
                  ['reports', 'Статистика'],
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
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === k
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Status / Progress Banners */}
          {(busyMsg || statusOk || errorMsg) && (
            <div className="px-6 pt-2">
              {busyMsg && (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-3.5 py-2.5 text-xs font-medium text-blue-800 dark:text-blue-200">
                  {busyMsg}
                </div>
              )}
              {statusOk && !busyMsg && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {statusOk}
                </div>
              )}
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2"
                >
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
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPhotosInPdf}
                      onChange={(e) => setShowPhotosInPdf(e.target.checked)}
                      className="accent-blue-700 w-4 h-4"
                    />
                    Включать портреты (300 DPI)
                  </label>
                  <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideLivingDetails}
                      onChange={(e) => setHideLivingDetails(e.target.checked)}
                      className="accent-blue-700 w-4 h-4"
                    />
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Скрыть даты и фото живых
                  </label>
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => handlePdf('A3')}
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      PDF для печати — Формат A3
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      420×297 мм · Векторный текст и чёткие портреты
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => handlePdf('A2')}
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      PDF для печати — Формат A2
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      594×420 мм · Настенный постер с крупными именами
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => handlePdf('PLOTTER')}
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-400 flex items-center justify-center shrink-0">
                    <FileDown className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      PDF для плоттера (1:1)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Размер листа подстраивается под древо — читаемо при 100+ персонах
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
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <FileDown className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Векторный SVG
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Для типографии, Inkscape и презентаций без потери качества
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
                      () => exportFullArchiveZip(setBusyMsg),
                      'Полный семейный архив (.zip) успешно создан.'
                    )
                  }
                  className="w-full text-left p-4 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center gap-3.5 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                    <FileArchive className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Полный семейный архив (.ZIP)
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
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
                      () => exportStructureJson(),
                      'Структура древа (.json) сохранена.'
                    )
                  }
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <FileJson className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Только структура (.JSON)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Граф, ФИО, даты, биографии и события — лёгкий файл для быстрой копии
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
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Globe className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Офлайн-версия древа (.HTML)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Один автономный защищённый файл для просмотра без интернета
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    runAction(() => exportGedcom(), 'Резервная копия GEDCOM (.ged) сохранена.')
                  }
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <FileDown className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Экспорт GEDCOM (.GED)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Стандарт 5.5.1 для переноса в другие программы генеалогии
                    </div>
                  </div>
                </button>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="w-full cursor-pointer p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 flex items-center justify-between gap-3 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <Upload className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Импортировать древо или архив
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Поддерживаются .json, .zip (полный архив) и .ged (с проверкой безопасности)
                        </div>
                      </div>
                    </div>
                    <span className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shrink-0 whitespace-nowrap">
                      Выбрать файл
                    </span>
                    <input
                      type="file"
                      accept=".json,.zip,.ged"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectImport(e.target.files?.[0]);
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
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Персон</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {people.length}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Живых: {stats.living} · Память: {stats.deceased}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Поколений / Союзов
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {stats.gens} / {unions.length}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Событий: {events.length} · Повтор.: {stats.multiSpousePeople}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <HardDrive className="w-3.5 h-3.5" /> Архив на диске
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {formatBytes(stats.totalMediaBytes)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Фото: {stats.photos} · Голос: {stats.audio} · Док.: {stats.docs}
                    </div>
                  </div>
                </div>

                {stats.topSurnames.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Частые фамилии в древе
                    </div>
                    <div className="space-y-1.5">
                      {stats.topSurnames.map(([name, cnt]) => (
                        <div key={name} className="flex items-center gap-2 text-xs">
                          <span className="w-32 truncate font-medium text-slate-700 dark:text-slate-300">
                            {name}
                          </span>
                          <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                              style={{ width: `${Math.round((cnt / people.length) * 100)}%` }}
                            />
                          </div>
                          <span className="w-8 text-right font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-400">
                            {cnt}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Задачи для пополнения архива
                  </div>
                  <div>
                    Не указан год рождения: <strong>{stats.missingBirth}</strong> чел. ·
                    Отсутствует портрет: <strong>{stats.missingPhoto}</strong> чел.
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    runAction(() => exportPeopleCsv(), 'Таблица CSV (Excel) успешно скачана.')
                  }
                  className={cardBtnCls}
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Скачать список персон (CSV для Excel)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      ФИО, девичья фамилия, даты, места и примечания в UTF-8
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingImportFile)}
        title="Заменить текущее древо?"
        message="Импорт заменит текущие данные в локальной базе браузера. Если нужно сохранить текущее древо, сначала скачайте резервную копию (.ZIP или .JSON)."
        confirmLabel="Импортировать"
        tone="danger"
        onCancel={() => setPendingImportFile(null)}
        onConfirm={() => {
          const f = pendingImportFile;
          setPendingImportFile(null);
          if (f) executeImport(f);
        }}
      />
    </>
  );
}
