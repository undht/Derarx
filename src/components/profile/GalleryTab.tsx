import { useEffect, useState } from 'react';
import { Camera, Star, Trash2, Users, Upload, X } from 'lucide-react';
import { db, createId } from '../../db/database';
import type { MediaItem, Person } from '../../types/family';
import { formatShortName } from '../../engine/formatters';

interface GalleryTabProps {
  person: Person;
  allPeople: Person[];
  photos: MediaItem[];
  onChanged: () => void;
}

export function GalleryTab({ person, allPeople, photos, onChanged }: GalleryTabProps) {
  const [urls, setUrls] = useState(() => new Map<string, string>());
  const [taggingPhotoId, setTaggingPhotoId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    const map = new Map<string, string>();
    for (const p of photos) {
      map.set(p.id, URL.createObjectURL(p.blob));
    }
    setUrls(map);
    return () => {
      map.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [photos]);

  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let firstId: string | undefined;
    for (const file of Array.from(files)) {
      const id = createId('m');
      if (!firstId) firstId = id;
      await db.media.add({
        id,
        personIds: [person.id],
        kind: 'photo',
        title: file.name.replace(/\.[^.]+$/, ''),
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
        size: file.size,
        blob: file,
        createdAt: Date.now(),
      });
    }
    // Automatically set as avatar if person doesn't have one yet
    if (!person.avatarMediaId && firstId) {
      await db.people.update(person.id, { avatarMediaId: firstId, updatedAt: Date.now() });
    }
    onChanged();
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

  const deletePhoto = async (item: MediaItem) => {
    if (!window.confirm('Удалить это фото?')) return;
    await db.media.delete(item.id);
    if (person.avatarMediaId === item.id) {
      await db.people.update(person.id, { avatarMediaId: undefined, updatedAt: Date.now() });
    }
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Camera className="w-4 h-4 text-sky-600" />
          Фотогалерея ({photos.length})
        </div>
        <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5">
          <Upload className="w-3.5 h-3.5" />
          Добавить фото
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleUploadPhotos(e.target.files)}
          />
        </label>
      </div>

      {photos.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          Фотографий пока нет. Загрузите портрет или групповой семейный снимок.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {photos.map((photo) => {
            const url = urls.get(photo.id);
            const isAvatar = person.avatarMediaId === photo.id;
            const isTagging = taggingPhotoId === photo.id;

            return (
              <div
                key={photo.id}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col"
              >
                <div
                  className="relative aspect-[4/3] bg-slate-100 cursor-pointer overflow-hidden"
                  onClick={() => setPreviewId(photo.id)}
                >
                  {url && (
                    <img
                      src={url}
                      alt={photo.title}
                      className="w-full h-full object-cover hover:scale-105 transition duration-300"
                    />
                  )}
                  {isAvatar && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-semibold">
                      Главное фото
                    </span>
                  )}
                </div>

                <div className="p-2.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-800 truncate">{photo.title}</div>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => setAsAvatar(photo.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 ${
                        isAvatar
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                      title="Сделать аватаром на древе"
                    >
                      <Star className="w-3 h-3" /> Аватар
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaggingPhotoId(isTagging ? null : photo.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 ${
                        isTagging
                          ? 'bg-violet-100 text-violet-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                      title="Отметить других родственников на групповом фото"
                    >
                      <Users className="w-3 h-3" /> {photo.personIds.length}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePhoto(photo)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Удалить фото"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isTagging && (
                    <div className="pt-2 border-t border-slate-100 space-y-1 max-h-32 overflow-y-auto">
                      <div className="text-[10px] font-semibold text-slate-500 uppercase">
                        Кто на фото (общий файл):
                      </div>
                      {allPeople.map((rel) => {
                        const checked = photo.personIds.includes(rel.id);
                        return (
                          <label
                            key={rel.id}
                            className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-0.5"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePersonTag(photo, rel.id)}
                              className="accent-blue-600"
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

      {/* Lightbox */}
      {previewId && urls.get(previewId) && (
        <div
          onClick={() => setPreviewId(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-6"
        >
          <button
            type="button"
            onClick={() => setPreviewId(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={urls.get(previewId)}
            alt="Просмотр"
            className="max-h-[88vh] max-w-[90vw] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
