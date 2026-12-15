import { useEffect, useState } from 'react';
import { Camera, Star, Trash2, Users, Upload, X, AlertCircle } from 'lucide-react';
import { db } from '../../db/database';
import { deleteMediaItem, saveMediaFile } from '../../db/actions';
import { getMediaBlob, loadThumbUrl } from '../../db/mediaCache';
import type { MediaItem, Person } from '../../types/family';
import { formatShortName } from '../../engine/formatters';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface GalleryTabProps {
  person: Person;
  allPeople: Person[];
  photos: MediaItem[];
  onChanged: () => void;
}

export function GalleryTab({ person, allPeople, photos, onChanged }: GalleryTabProps) {
  const [thumbUrls, setThumbUrls] = useState(() => new Map<string, string>());
  const [taggingPhotoId, setTaggingPhotoId] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Load lightweight 144px thumbnails from LRU cache (zero full-res decoding for grid!)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = new Map<string, string>();
      await Promise.all(
        photos.map(async (p) => {
          const url = await loadThumbUrl(p.id);
          if (url) next.set(p.id, url);
        })
      );
      if (!cancelled) setThumbUrls(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [photos]);

  // Load full-resolution photo ON DEMAND only while Lightbox is open, and revoke immediately on close
  useEffect(() => {
    if (!lightboxId) {
      setLightboxUrl(null);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    getMediaBlob(lightboxId).then((blob) => {
      if (cancelled || !blob) return;
      createdUrl = URL.createObjectURL(blob);
      setLightboxUrl(createdUrl);
    });
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [lightboxId]);

  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');
    try {
      let firstId: string | undefined;
      for (const file of Array.from(files)) {
        const saved = await saveMediaFile({
          personIds: [person.id],
          kind: 'photo',
          blob: file,
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
        });
        if (!firstId) firstId = saved.id;
      }
      if (!person.avatarMediaId && firstId) {
        await db.people.update(person.id, { avatarMediaId: firstId, updatedAt: Date.now() });
      }
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось загрузить фото.');
    }
  };

  const setAsAvatar = async (mediaId: string) => {
    await db.people.update(person.id, { avatarMediaId: mediaId, updatedAt: Date.now() });
    onChanged();
  };

  const togglePersonTag = async (item: MediaItem, targetId: string) => {
    const exists = item.personIds.includes(targetId);
    const nextIds = exists
      ? item.personIds.filter((id) => id !== targetId)
      : [...item.personIds, targetId];
    if (nextIds.length === 0) return;
    await db.media.update(item.id, { personIds: nextIds });
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 tabular-nums">
          <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          Фотогалерея ({photos.length})
        </div>
        <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 flex items-center gap-1.5 transition-colors">
          <Upload className="w-3.5 h-3.5" />
          Добавить фото
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              handleUploadPhotos(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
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

      {photos.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          Фотографий пока нет. Загрузите портрет или групповой семейный снимок.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {photos.map((photo) => {
            const url = thumbUrls.get(photo.id);
            const isAvatar = person.avatarMediaId === photo.id;
            const isTagging = taggingPhotoId === photo.id;

            return (
              <div
                key={photo.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxId(photo.id)}
                  className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden block w-full text-left"
                  aria-label={`Открыть фото «${photo.title}»`}
                >
                  {url ? (
                    <img
                      src={url}
                      alt={photo.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <Camera className="w-6 h-6" />
                    </div>
                  )}
                </button>

                <div className="p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {photo.title}
                    </div>
                    {isAvatar && (
                      <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 shrink-0">
                        Портрет
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => setAsAvatar(photo.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors ${
                        isAvatar
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                      title="Сделать портретом на древе"
                    >
                      <Star className="w-3 h-3" /> Аватар
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaggingPhotoId(isTagging ? null : photo.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 font-mono tabular-nums transition-colors ${
                        isTagging
                          ? 'bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                      title="Отметить родственников на общем фото"
                    >
                      <Users className="w-3 h-3" /> {photo.personIds.length}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(photo)}
                      aria-label={`Удалить фото «${photo.title}»`}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                      title="Удалить фото"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isTagging && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 max-h-32 overflow-y-auto">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Кто на фото (общий файл):
                      </div>
                      {allPeople.map((rel) => {
                        const checked = photo.personIds.includes(rel.id);
                        return (
                          <label
                            key={rel.id}
                            className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer py-0.5"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePersonTag(photo, rel.id)}
                              className="accent-blue-700"
                            />
                            <span className="truncate">{formatShortName(rel)}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full-Resolution On-Demand Lightbox */}
      {lightboxId && lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр фотографии"
          onClick={() => setLightboxId(null)}
          className="fixed inset-0 z-[60] bg-slate-950/85 flex items-center justify-center p-6"
        >
          <button
            type="button"
            onClick={() => setLightboxId(null)}
            aria-label="Закрыть просмотр"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Просмотр"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[90vw] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить фотографию?"
        message={`Фото «${deleteTarget?.title ?? ''}» будет удалено из локального архива.`}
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
