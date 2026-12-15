import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, Trash2, Download, Volume2 } from 'lucide-react';
import { db, createId } from '../../db/database';
import type { MediaItem } from '../../types/family';
import { formatBytes } from '../../engine/formatters';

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

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const map = new Map<string, string>();
    for (const item of audioItems) {
      map.set(item.id, URL.createObjectURL(item.blob));
    }
    setUrls(map);
    return () => {
      map.forEach((u) => URL.revokeObjectURL(u));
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
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const ext = finalMime.includes('ogg') ? 'ogg' : 'webm';
        const stamp = new Date().toISOString().slice(0, 10);
        const title = recTitle.trim() || `Голосовая запись (${stamp})`;

        await db.media.add({
          id: createId('m'),
          personIds: [personId],
          kind: 'audio',
          title,
          category: 'Голос родственника',
          mimeType: finalMime,
          fileName: `voice_${stamp}_${Date.now()}.${ext}`,
          size: blob.size,
          blob,
          transcription: '',
          createdAt: Date.now(),
        });

        setRecTitle('');
        stream.getTracks().forEach((t) => t.stop());
        onChanged();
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
    for (const file of Array.from(files)) {
      await db.media.add({
        id: createId('m'),
        personIds: [personId],
        kind: 'audio',
        title: file.name.replace(/\.[^.]+$/, ''),
        category: 'Аудиозапись',
        mimeType: file.type || 'audio/mpeg',
        fileName: file.name,
        size: file.size,
        blob: file,
        transcription: '',
        createdAt: Date.now(),
      });
    }
    onChanged();
  };

  const updateTranscription = async (id: string, transcription: string) => {
    await db.media.update(id, { transcription });
  };

  const deleteAudio = async (id: string) => {
    if (!window.confirm('Удалить эту аудиозапись из архива?')) return;
    await db.media.delete(id);
    onChanged();
  };

  const downloadItem = (item: MediaItem) => {
    const url = urls.get(item.id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = item.fileName;
    a.click();
  };

  const fmtTime = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      {/* Recorder + Upload Bar */}
      <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-violet-950">
            <Volume2 className="w-4 h-4 text-violet-600" />
            Аудиоархив голоса
          </div>
          <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-semibold text-violet-700 hover:bg-violet-50 flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            Загрузить MP3 / WAV
            <input
              type="file"
              accept="audio/*"
              multiple
              className="hidden"
              onChange={(e) => handleUploadAudio(e.target.files)}
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <input
            value={recTitle}
            onChange={(e) => setRecTitle(e.target.value)}
            placeholder="Название записи (напр. Рассказ о детстве)"
            className="flex-1 rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-violet-400"
          />
          {!recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="px-3.5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold hover:bg-violet-700 flex items-center gap-1.5 shrink-0"
            >
              <Mic className="w-3.5 h-3.5" />
              Записать голос
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 flex items-center gap-1.5 shrink-0 animate-pulse"
            >
              <Square className="w-3.5 h-3.5" />
              Стоп ({fmtTime(recSeconds)})
            </button>
          )}
        </div>
        {recError && <p className="text-xs text-rose-600">{recError}</p>}
      </div>

      {/* Audio List */}
      {audioItems.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          Аудиозаписей пока нет. Запишите голос родственника или загрузите файл.
        </div>
      ) : (
        <div className="space-y-3">
          {audioItems.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{item.title}</div>
                  <div className="text-[11px] text-slate-400">
                    {item.fileName} · {formatBytes(item.size)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadItem(item)}
                    title="Скачать файл"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteAudio(item.id)}
                    title="Удалить"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {urls.get(item.id) && (
                <audio controls src={urls.get(item.id)} className="w-full h-9" />
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Расшифровка речи (участвует в поиске по архиву)
                </label>
                <textarea
                  rows={2}
                  defaultValue={item.transcription ?? ''}
                  onBlur={(e) => updateTranscription(item.id, e.target.value)}
                  placeholder="Запишите основные тезисы или расшифровку аудио..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
