import { useEffect, useState } from 'react';
import { FileText, Upload, Trash2, Download, Eye, X, AlertCircle } from 'lucide-react';
import { db } from '../../db/database';
import { deleteMediaItem, saveMediaFile } from '../../db/actions';
import { getMediaBlob, loadThumbUrl } from '../../db/mediaCache';
import { triggerDownload } from '../../export/archiveExport';
import { isSafePreviewImageMime } from '../../engine/security';
import type { MediaItem } from '../../types/family';
import { formatBytes } from '../../engine/formatters';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface DocumentsVaultTabProps {
  personId: string;
  documents: MediaItem[];
  onChanged: () => void;
}

const DOC_CATEGORIES = [
  'Военный билет / Призывной лист',
  'Свидетельство о рождении',
  'Свидетельство о браке',
  'Архивная справка / Выписка',
  'Письмо / Дневник',
  'Диплом / Трудовая книжка',
  'Другой документ',
];

export function DocumentsVaultTab({ personId, documents, onChanged }: DocumentsVaultTabProps) {
  const [category, setCategory] = useState(DOC_CATEGORIES[0]);
  const [imageThumbs, setImageThumbs] = useState(() => new Map<string, string>());
  const [textPreviews, setTextPreviews] = useState(() => new Map<string, string>());
  const [previewDoc, setPreviewDoc] = useState<{ item: MediaItem; imageUrl?: string; fullText?: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Load safe previews lazily with unmount cancellation guard
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const nextThumbs = new Map<string, string>();
      const nextTexts = new Map<string, string>();

      for (const doc of documents) {
        if (cancelled) return;
        if (isSafePreviewImageMime(doc.mimeType)) {
          const thumb = await loadThumbUrl(doc.id);
          if (thumb) nextThumbs.set(doc.id, thumb);
        } else if (doc.mimeType === 'text/plain' || doc.fileName.toLowerCase().endsWith('.txt')) {
          try {
            const blob = await getMediaBlob(doc.id);
            if (blob) {
              const txt = await blob.slice(0, 4096).text();
              nextTexts.set(doc.id, txt.slice(0, 600));
            }
          } catch {
            // ignore
          }
        }
      }

      if (!cancelled) {
        setImageThumbs(nextThumbs);
        setTextPreviews(nextTexts);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [documents]);

  // Revoke lightbox image URL when preview closes
  useEffect(() => {
    return () => {
      if (previewDoc?.imageUrl) URL.revokeObjectURL(previewDoc.imageUrl);
    };
  }, [previewDoc]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');
    try {
      for (const file of Array.from(files)) {
        let initialTranscription = '';
        if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
          try {
            initialTranscription = (await file.slice(0, 20_000).text()).slice(0, 5000);
          } catch {
            // ignore
          }
        }
        await saveMediaFile({
          personIds: [personId],
          kind: 'document',
          blob: file,
          category,
          mimeType: file.type || 'application/octet-stream',
          fileName: file.name,
          transcription: initialTranscription,
        });
      }
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось загрузить документ.');
    }
  };

  const handleDownload = async (doc: MediaItem) => {
    const blob = await getMediaBlob(doc.id);
    if (blob) triggerDownload(blob, doc.fileName);
  };

  const handleSafePreview = async (doc: MediaItem) => {
    const blob = await getMediaBlob(doc.id);
    if (!blob) return;
    if (isSafePreviewImageMime(doc.mimeType)) {
      const url = URL.createObjectURL(blob);
      setPreviewDoc({ item: doc, imageUrl: url });
    } else if (doc.mimeType === 'text/plain' || doc.fileName.toLowerCase().endsWith('.txt')) {
      const text = (await blob.slice(0, 100_000).text()).slice(0, 30_000);
      setPreviewDoc({ item: doc, fullText: text });
    } else {
      // Non-raster / binary documents (PDF, DOCX, etc.) download safely instead of executing inline
      triggerDownload(blob, doc.fileName);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          Документы, сканы и справки
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Категория документа"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="flex-1 min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 flex items-center gap-1.5 transition-colors">
            <Upload className="w-3.5 h-3.5" />
            Прикрепить файл
            <input
              type="file"
              multiple
              accept=".pdf,.txt,.doc,.docx,.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp,application/pdf,text/plain"
              className="hidden"
              onChange={(e) => {
                handleUpload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {documents.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          Документов пока нет. Загрузите сканы, PDF или текстовые файлы (военные билеты, письма, выписки).
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => {
            const thumb = imageThumbs.get(doc.id);
            const txtPreview = textPreviews.get(doc.id);
            const canPreview =
              isSafePreviewImageMime(doc.mimeType) ||
              doc.mimeType === 'text/plain' ||
              doc.fileName.toLowerCase().endsWith('.txt');

            return (
              <div
                key={doc.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      {doc.category || 'Документ'}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {doc.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {doc.fileName} · {formatBytes(doc.size)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {canPreview && (
                      <button
                        type="button"
                        onClick={() => handleSafePreview(doc)}
                        aria-label={`Просмотреть «${doc.title}»`}
                        title="Безопасный просмотр"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownload(doc)}
                      aria-label={`Скачать «${doc.title}»`}
                      title="Скачать"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(doc)}
                      aria-label={`Удалить «${doc.title}»`}
                      title="Удалить"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {thumb && (
                  <button
                    type="button"
                    onClick={() => handleSafePreview(doc)}
                    className="block w-full rounded-lg overflow-hidden border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  >
                    <img
                      src={thumb}
                      alt={doc.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="max-h-44 object-contain w-full"
                    />
                  </button>
                )}

                {txtPreview && (
                  <pre className="text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-xl p-2.5 overflow-x-auto whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-36">
                    {txtPreview}
                  </pre>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Расшифровка текста / Заметки по документу
                  </label>
                  <textarea
                    key={`${doc.id}_${doc.transcription ?? ''}`}
                    rows={2}
                    defaultValue={doc.transcription ?? ''}
                    onBlur={async (e) => {
                      if (e.target.value !== (doc.transcription ?? '')) {
                        await db.media.update(doc.id, { transcription: e.target.value });
                        onChanged();
                      }
                    }}
                    placeholder="Перепишите рукописный текст или реквизиты архива для быстрого поиска..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Safe In-App Document Preview Modal (no untrusted target=_blank blob execution) */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Просмотр: ${previewDoc.item.title}`}
          onClick={() => setPreviewDoc(null)}
          className="fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {previewDoc.item.title}
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Закрыть просмотр"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 flex items-center justify-center bg-slate-50 dark:bg-slate-950">
              {previewDoc.imageUrl && (
                <img
                  src={previewDoc.imageUrl}
                  alt={previewDoc.item.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] max-w-full object-contain rounded-lg"
                />
              )}
              {previewDoc.fullText !== undefined && (
                <pre className="w-full text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-mono">
                  {previewDoc.fullText}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить документ?"
        message={`Документ «${deleteTarget?.title ?? ''}» будет удалён из локального архива.`}
        confirmLabel="Удалить"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const id = deleteTarget.id;
          setDeleteTarget(null);
          await deleteMediaItem(id);
          onChanged();
        }}
      />
    </div>
  );
}
