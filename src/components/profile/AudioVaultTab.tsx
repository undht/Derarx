import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, Trash2, Download, Volume2, AlertCircle } from 'lucide-react';
import { db } from '../../db/database';
import { deleteMediaItem, saveMediaFile } from '../../db/actions';
import { getMediaBlob } from '../../db/mediaCache';
import { triggerDownload } from '../../export/archiveExport';
import type { MediaItem } from '../../types/family';
import { formatBytes } from '../../engine/formatters';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface AudioVaultTabProps {
  personId: string;
  audioItems: MediaItem[];
  onChanged: () => void;
}

export function AudioVaultTab({ personId, audioItems, onChanged }: AudioVaultTabProps) {
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recError, setRecError] = useState('');
  const [recTitle, setRecTitle] = useState('');
  const [urls, setUrls] = useState(() => new Map<string, string>());
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Load audio ObjectURLs lazily only while Audio tab is open, revoking cleanly on unmount
  useEffect(() => {
    let cancelled = false;
    const created = new Map<string, string>();

    (async () => {
      for (const item of audioItems) {
        const blob = await getMediaBlob(item.id);
        if (cancelled) {
          created.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        if (blob) created.set(item.id, URL.createObjectURL(blob));
      }
      if (!cancelled) setUrls(new Map(created));
    })();

    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [audioItems]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startRecording = async () => {
    setRecError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setRecError('Браузер не поддерживает запись с микрофона в этом контексте.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        try {
          const finalMime = recorder.mimeType || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: finalMime });
          const ext = finalMime.includes('ogg') ? 'ogg' : 'webm';
          const stamp = new Date().toISOString().slice(0, 10);
          const title = recTitle.trim() || `Голосовая запись (${stamp})`;

          await saveMediaFile({
            personIds: [personId],
            kind: 'audio',
            blob,
            title,
            category: 'Голос родственника',
            mimeType: finalMime,
            fileName: `voice_${stamp}_${Date.now()}.${ext}`,
          });
          setRecTitle('');
          onChanged();
        } catch (err) {
          setRecError(err instanceof Error ? err.message : 'Ошибка сохранения записи.');
        } finally {
          stream.getTracks().forEach((t) => t.stop());
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      setRecError('Нет доступа к микрофону. Разрешите доступ в браузере или загрузите аудиофайл.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    mediaRecorderRef.current?.stop();
  };

  const handleUploadAudio = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setRecError('');
    try {
      for (const file of Array.from(files)) {
        await saveMediaFile({
          personIds: [personId],
          kind: 'audio',
          blob: file,
          category: 'Аудиозапись',
          mimeType: file.type || 'audio/mpeg',
          fileName: file.name,
        });
      }
      onChanged();
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Не удалось загрузить аудиофайл.');
    }
  };

  const updateTranscription = async (id: string, transcription: string) => {
    await db.media.update(id, { transcription });
    onChanged();
  };

  const downloadItem = async (item: MediaItem) => {
    const blob = await getMediaBlob(item.id);
    if (blob) triggerDownload(blob, item.fileName);
  };

  const fmtTime = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Volume2 className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            Аудиоархив голоса
          </div>
          <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors">
            <Upload className="w-3.5 h-3.5" />
            Загрузить аудио
            <input
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleUploadAudio(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <input
            value={recTitle}
            onChange={(e) => setRecTitle(e.target.value)}
            placeholder="Название записи (напр. Рассказ о детстве)"
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
          />
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="px-3.5 py-2 rounded-xl bg-violet-700 text-white text-xs font-semibold hover:bg-violet-800 flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Mic className="w-3.5 h-3.5" />
              Записать
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 flex items-center gap-1.5 shrink-0 font-mono tabular-nums"
            >
              <Square className="w-3.5 h-3.5" />
              Стоп ({fmtTime(recSeconds)})
            </button>
          )}
        </div>
        {recError && (
          <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {recError}
          </p>
        )}
      </div>

      {audioItems.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          Аудиозаписей пока нет. Запишите голос родственника или загрузите файл.
        </div>
      ) : (
        <div className="space-y-3">
          {audioItems.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {item.fileName} · {formatBytes(item.size)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadItem(item)}
                    aria-label={`Скачать «${item.title}»`}
                    title="Скачать файл"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`Удалить «${item.title}»`}
                    title="Удалить"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {urls.get(item.id) && (
                <audio controls src={urls.get(item.id)} className="w-full h-9" />
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Расшифровка речи (участвует в поиске по архиву)
                </label>
                <textarea
                  key={`${item.id}_${item.transcription ?? ''}`}
                  rows={2}
                  defaultValue={item.transcription ?? ''}
                  onBlur={(e) => {
                    if (e.target.value !== (item.transcription ?? '')) {
                      updateTranscription(item.id, e.target.value);
                    }
                  }}
                  placeholder="Запишите основные тезисы или расшифровку аудио..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить аудиозапись?"
        message={`Запись «${deleteTarget?.title ?? ''}» будет безвозвратно удалена из локального архива.`}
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
