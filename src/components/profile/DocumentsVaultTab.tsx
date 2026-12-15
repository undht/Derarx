import { useEffect, useState } from 'react';
import { FileText, Upload, Trash2, Download, ExternalLink } from 'lucide-react';
import { db, createId } from '../../db/database';
import type { MediaItem } from '../../types/family';
import { formatBytes } from '../../engine/formatters';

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
  const [urls, setUrls] = useState(() => new Map<string, string>());
  const [textPreviews, setTextPreviews] = useState(() => new Map<string, string>());

  useEffect(() => {
    const map = new Map<string, string>();
    for (const doc of documents) {
      map.set(doc.id, URL.createObjectURL(doc.blob));
    }
    setUrls(map);

    // Load preview snippets for plain text files
    (async () => {
      const previews = new Map<string, string>();
      for (const doc of documents) {
        if (doc.mimeType.startsWith('text/') || doc.fileName.toLowerCase().endsWith('.txt')) {
          try {
            const txt = await doc.blob.text();
            previews.set(doc.id, txt.slice(0, 600));
          } catch {
            // ignore
          }
        }
      }
      setTextPreviews(previews);
    })();

    return () => {
      map.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [documents]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      let initialTranscription = '';
      if (file.type.startsWith('text/') || file.name.toLowerCase().endsWith('.txt')) {
        try {
          initialTranscription = (await file.text()).slice(0, 5000);
        } catch {
          // ignore
        }
      }
      await db.media.add({
        id: createId('m'),
        personIds: [personId],
        kind: 'document',
        title: file.name.replace(/\.[^.]+$/, ''),
        category,
        mimeType: file.type || 'application/octet-stream',
        fileName: file.name,
        size: file.size,
        blob: file,
        transcription: initialTranscription,
        createdAt: Date.now(),
      });
    }
    onChanged();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Удалить этот документ из архива?')) return;
    await db.media.delete(id);
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
          <FileText className="w-4 h-4 text-amber-600" />
          Документы, сканы и призывные листы
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="flex-1 min-w-[200px] rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            Прикрепить файл
            <input
              type="file"
              multiple
              accept=".pdf,.txt,.doc,.docx,.jpg,.jpeg,.png,.webp,image/*,application/pdf,text/plain"
              className="hidden"
              onChange={(e) => handleUpload(e.target.files)}
            />
          </label>
        </div>
      </div>

      {documents.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          Документов пока нет. Загрузите сканы, PDF или текстовые файлы (военные билеты, письма, выписки).
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => {
            const url = urls.get(doc.id);
            const isImage = doc.mimeType.startsWith('image/');
            const txtPreview = textPreviews.get(doc.id);

            return (
              <div
                key={doc.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 mb-1">
                      {doc.category || 'Документ'}
                    </span>
                    <div className="text-sm font-semibold text-slate-900 truncate">{doc.title}</div>
                    <div className="text-[11px] text-slate-400">
                      {doc.fileName} · {formatBytes(doc.size)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {url && (
                      <>
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          title="Открыть в новой вкладке"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                        <a
                          href={url}
                          download={doc.fileName}
                          title="Скачать"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(doc.id)}
                      title="Удалить"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isImage && url && (
                  <img
                    src={url}
                    alt={doc.title}
                    className="max-h-48 rounded-xl border border-slate-100 object-contain bg-slate-50 w-full"
                  />
                )}

                {txtPreview && (
                  <pre className="text-[11px] bg-slate-50 border border-slate-100 rounded-xl p-2.5 overflow-x-auto whitespace-pre-wrap text-slate-700 max-h-36">
                    {txtPreview}
                  </pre>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Расшифровка текста / Заметки по документу
                  </label>
                  <textarea
                    rows={2}
                    defaultValue={doc.transcription ?? ''}
                    onBlur={(e) => db.media.update(doc.id, { transcription: e.target.value })}
                    placeholder="Перепишите рукописный текст или реквизиты архива для быстрого поиска..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
