import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  BookOpen,
  Calendar,
  Camera,
  Mic,
  FileText,
  Sparkles,
  Trash2,
  UserPlus,
  Heart,
  Baby,
  Upload,
  Check,
  UserCircle2,
  AlertTriangle,
} from 'lucide-react';
import { db } from '../../db/database';
import {
  attachChildToUnion,
  deletePersonAndCleanUnions,
  detachChildFromUnion,
  removePartnerFromUnion,
  saveMediaFile,
  setFocalPerson,
  type RelationKind,
} from '../../db/actions';
import { getCachedThumbUrl, loadThumbUrl } from '../../db/mediaCache';
import { isSafePreviewImageMime, SECURITY_LIMITS } from '../../engine/security';
import type {
  FuzzyDate,
  Gender,
  LifeEvent,
  MediaItem,
  Person,
  Union,
  UnionType,
} from '../../types/family';
import {
  formatFullName,
  formatShortName,
  formatUnionType,
  getInitials,
} from '../../engine/formatters';
import { findPotentialDuplicates, type DuplicateMatch } from '../../engine/duplicates';
import { FuzzyDateInput } from './FuzzyDateInput';
import { EventsTab } from './EventsTab';
import { GalleryTab } from './GalleryTab';
import { AudioVaultTab } from './AudioVaultTab';
import { DocumentsVaultTab } from './DocumentsVaultTab';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface ProfileDrawerProps {
  person: Person;
  allPeople: Person[];
  allUnions: Union[];
  allEvents: LifeEvent[];
  allMedia: MediaItem[];
  kinshipLabel: string;
  isFocal: boolean;
  onClose: () => void;
  onChanged: () => void;
  onSelectPerson: (id: string) => void;
  onQuickAdd: (personId: string, relation: RelationKind) => void;
}

type DrawerTab = 'bio' | 'events' | 'gallery' | 'audio' | 'docs';

type PendingConfirm =
  | { kind: 'delete-person' }
  | { kind: 'delete-union'; unionId: string }
  | null;

export function ProfileDrawer({
  person,
  allPeople,
  allUnions,
  allEvents,
  allMedia,
  kinshipLabel,
  isFocal,
  onClose,
  onChanged,
  onSelectPerson,
  onQuickAdd,
}: ProfileDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('bio');

  const [lastName, setLastName] = useState(person.lastName);
  const [firstName, setFirstName] = useState(person.firstName);
  const [patronymic, setPatronymic] = useState(person.patronymic);
  const [birthLastName, setBirthLastName] = useState(person.birthLastName);
  const [gender, setGender] = useState<Gender>(person.gender);
  const [isLiving, setIsLiving] = useState(person.isLiving);
  const [birthDate, setBirthDate] = useState<FuzzyDate | undefined>(person.birthDate);
  const [birthPlace, setBirthPlace] = useState(person.birthPlace);
  const [deathDate, setDeathDate] = useState<FuzzyDate | undefined>(person.deathDate);
  const [deathPlace, setDeathPlace] = useState(person.deathPlace);
  const [note, setNote] = useState(person.note);
  const [biography, setBiography] = useState(person.biography);

  const [savedPulse, setSavedPulse] = useState(false);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [confirmState, setConfirmState] = useState<PendingConfirm>(null);

  useEffect(() => {
    setLastName(person.lastName);
    setFirstName(person.firstName);
    setPatronymic(person.patronymic);
    setBirthLastName(person.birthLastName);
    setGender(person.gender);
    setIsLiving(person.isLiving);
    setBirthDate(person.birthDate);
    setBirthPlace(person.birthPlace);
    setDeathDate(person.deathDate);
    setDeathPlace(person.deathPlace);
    setNote(person.note);
    setBiography(person.biography);
    setDuplicates(null);
    setFormNotice(null);
  }, [person]);

  const personEvents = useMemo(
    () => allEvents.filter((e) => e.personId === person.id),
    [allEvents, person.id]
  );

  const personMedia = useMemo(
    () => allMedia.filter((m) => m.personIds.includes(person.id)),
    [allMedia, person.id]
  );

  const photos = useMemo(() => personMedia.filter((m) => m.kind === 'photo'), [personMedia]);
  const audioItems = useMemo(() => personMedia.filter((m) => m.kind === 'audio'), [personMedia]);
  const documents = useMemo(() => personMedia.filter((m) => m.kind === 'document'), [personMedia]);

  // Lazy LRU thumbnail load for portrait (zero full-res blob retained in React state)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() =>
    person.avatarMediaId ? (getCachedThumbUrl(person.avatarMediaId) ?? null) : null
  );

  useEffect(() => {
    if (!person.avatarMediaId) {
      setAvatarUrl(null);
      return;
    }
    const cached = getCachedThumbUrl(person.avatarMediaId);
    if (cached) {
      setAvatarUrl(cached);
      return;
    }
    let cancelled = false;
    loadThumbUrl(person.avatarMediaId).then((url) => {
      if (!cancelled) setAvatarUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [person.avatarMediaId]);

  const peopleMap = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  const partnerUnions = useMemo(
    () => allUnions.filter((u) => u.partnerIds.includes(person.id)),
    [allUnions, person.id]
  );

  const parentUnions = useMemo(
    () => allUnions.filter((u) => u.childIds.includes(person.id)),
    [allUnions, person.id]
  );

  const handleSave = useCallback(async () => {
    const trimmedFirst = firstName.trim();
    if (!trimmedFirst) {
      setFormNotice('Укажите имя персоны перед сохранением.');
      return;
    }
    setFormNotice(null);
    await db.people.update(person.id, {
      lastName: lastName.trim(),
      firstName: trimmedFirst,
      patronymic: patronymic.trim(),
      birthLastName: birthLastName.trim(),
      gender,
      isLiving,
      birthDate,
      birthPlace: birthPlace.trim(),
      deathDate: isLiving ? undefined : deathDate,
      deathPlace: isLiving ? '' : deathPlace.trim(),
      note: note.slice(0, SECURITY_LIMITS.MAX_NOTE_LEN),
      biography: biography.slice(0, SECURITY_LIMITS.MAX_BIO_LEN),
      updatedAt: Date.now(),
    });
    setSavedPulse(true);
    setTimeout(() => setSavedPulse(false), 1500);
    onChanged();
  }, [
    biography,
    birthDate,
    birthLastName,
    birthPlace,
    deathDate,
    deathPlace,
    firstName,
    gender,
    isLiving,
    lastName,
    note,
    onChanged,
    patronymic,
    person.id,
  ]);

  // Ctrl/Cmd+S saves profile; Escape closes drawer when no confirm modal is active
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (e.key === 'Escape' && !confirmState) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, onClose, confirmState]);

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    setFormNotice(null);
    if (!isSafePreviewImageMime(file.type)) {
      setFormNotice('Для портрета поддерживаются форматы JPG, PNG, WebP или GIF.');
      return;
    }
    try {
      const saved = await saveMediaFile({
        personIds: [person.id],
        kind: 'photo',
        blob: file,
        fileName: file.name,
        title: `Портрет: ${formatShortName(person)}`,
        mimeType: file.type,
      });
      await db.people.update(person.id, { avatarMediaId: saved.id, updatedAt: Date.now() });
      onChanged();
    } catch (err) {
      setFormNotice(err instanceof Error ? err.message : 'Не удалось сохранить портрет.');
    }
  };

  const handleQuickDropFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFormNotice(null);
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const kind = isSafePreviewImageMime(file.type)
        ? 'photo'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'document';
      try {
        await saveMediaFile({
          personIds: [person.id],
          kind,
          blob: file,
          fileName: file.name,
          category: kind === 'document' ? 'Прикреплённый файл' : undefined,
          mimeType: file.type,
        });
      } catch (err) {
        errors.push(err instanceof Error ? err.message : file.name);
      }
    }
    if (errors.length > 0) {
      setFormNotice(errors[0]);
    }
    onChanged();
  };

  const handleRequestDeletePerson = () => {
    if (allPeople.length <= 1) {
      setFormNotice('Нельзя удалить единственную персону в древе.');
      return;
    }
    setConfirmState({ kind: 'delete-person' });
  };

  const handleConfirmAction = async () => {
    if (!confirmState) return;
    if (confirmState.kind === 'delete-person') {
      setConfirmState(null);
      await deletePersonAndCleanUnions(person.id);
      onClose();
      onChanged();
      return;
    }
    if (confirmState.kind === 'delete-union') {
      const unionId = confirmState.unionId;
      setConfirmState(null);
      await db.unions.delete(unionId);
      onChanged();
    }
  };

  const handleUpdateUnionType = async (unionId: string, type: UnionType) => {
    await db.unions.update(unionId, { type, updatedAt: Date.now() });
    onChanged();
  };

  const inputClass =
    'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-colors';

  return (
    <>
      <aside
        aria-label="Анкета и личный архив персоны"
        className="w-full sm:w-[500px] lg:w-[540px] max-w-full h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col shrink-0"
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <label
              title="Загрузить портрет (JPG, PNG, WebP)"
              className="relative w-13 h-13 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-sm flex items-center justify-center overflow-hidden cursor-pointer shrink-0 group"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt={person.firstName} className="w-full h-full object-cover" />
              ) : (
                <span>{getInitials(person)}</span>
              )}
              <div className="absolute inset-0 bg-slate-950/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Camera className="w-4 h-4 text-white" />
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  void handleAvatarUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-bold text-slate-900 dark:text-slate-50 truncate leading-tight">
                {formatFullName(person)}
              </h2>
              <div className="flex items-center gap-2.5 mt-1 text-xs">
                {kinshipLabel && (
                  <span className="font-medium text-blue-700 dark:text-blue-400">
                    {kinshipLabel}
                  </span>
                )}
                {kinshipLabel && !isFocal && (
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                )}
                {!isFocal && (
                  <button
                    type="button"
                    onClick={async () => {
                      await setFocalPerson(person.id);
                      onChanged();
                    }}
                    className="font-medium text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <UserCircle2 className="w-3.5 h-3.5" />
                    Сделать центром
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRequestDeletePerson}
              aria-label="Удалить персону"
              title="Удалить персону"
              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть анкету"
              title="Закрыть панель (Esc)"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {formNotice && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2"
            >
              <span>{formNotice}</span>
              <button
                type="button"
                onClick={() => setFormNotice(null)}
                aria-label="Скрыть уведомление"
                className="text-amber-600 dark:text-amber-400 hover:opacity-75"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Core Identity Form */}
          <section className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Фамилия
                </label>
                <input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Имя *
                </label>
                <input
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value);
                    if (formNotice) setFormNotice(null);
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Отчество
                </label>
                <input
                  value={patronymic}
                  onChange={(e) => setPatronymic(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Фамилия при рождении
                </label>
                <input
                  value={birthLastName}
                  onChange={(e) => setBirthLastName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Пол
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['M', 'М'],
                      ['F', 'Ж'],
                      ['U', '?'],
                    ] as const
                  ).map(([g, label]) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGender(g)}
                      className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        gender === g
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Статус
                </label>
                <select
                  value={isLiving ? 'alive' : 'dead'}
                  onChange={(e) => setIsLiving(e.target.value === 'alive')}
                  className={inputClass}
                >
                  <option value="alive">Жив(а)</option>
                  <option value="dead">Умер(ла)</option>
                </select>
              </div>
            </div>

            <FuzzyDateInput label="Дата рождения" value={birthDate} onChange={setBirthDate} />

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Место рождения
              </label>
              <input
                value={birthPlace}
                onChange={(e) => setBirthPlace(e.target.value)}
                placeholder="Напр.: Москва / Санкт-Петербург"
                className={inputClass}
              />
            </div>

            {!isLiving && (
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                <FuzzyDateInput label="Дата смерти" value={deathDate} onChange={setDeathDate} />
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Место смерти / захоронения
                  </label>
                  <input
                    value={deathPlace}
                    onChange={(e) => setDeathPlace(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Краткое примечание
                </label>
                <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                  {note.length}/{SECURITY_LIMITS.MAX_NOTE_LEN}
                </span>
              </div>
              <input
                maxLength={SECURITY_LIMITS.MAX_NOTE_LEN}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Например: Профессор истории, ветеран"
                className={inputClass}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDuplicates(findPotentialDuplicates(person, allPeople))}
                className="px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Проверить дубликаты
              </button>

              <button
                type="button"
                onClick={() => void handleSave()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {savedPulse ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Сохранено
                  </>
                ) : (
                  'Сохранить'
                )}
              </button>
            </div>

            {duplicates !== null && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3 text-xs space-y-2">
                {duplicates.length === 0 ? (
                  <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Потенциальных дубликатов в древе не найдено.
                  </div>
                ) : (
                  <>
                    <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Найдены похожие персоны:
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-700">
                      {duplicates.map((m) => (
                        <button
                          key={m.person.id}
                          type="button"
                          onClick={() => onSelectPerson(m.person.id)}
                          className="w-full text-left py-2 hover:text-blue-700 dark:hover:text-blue-400 flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {formatFullName(m.person)}
                          </span>
                          <span className="text-[11px] text-amber-700 dark:text-amber-400">
                            {m.reasons.join(' · ')}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Family Links */}
          <section className="pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Родственные связи
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onQuickAdd(person.id, 'parent')}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  Родитель
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAdd(person.id, 'spouse')}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <Heart className="w-3.5 h-3.5 text-rose-500" />
                  Брак
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAdd(person.id, 'child')}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <Baby className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Ребёнок
                </button>
              </div>
            </div>

            {parentUnions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Родители
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
                  {parentUnions.map((u) => {
                    const parents = u.partnerIds
                      .map((id) => peopleMap.get(id))
                      .filter((p): p is Person => Boolean(p));
                    return (
                      <div
                        key={u.id}
                        className="px-3 py-2.5 text-xs flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-800/30"
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {parents.map((pr) => (
                            <span key={pr.id} className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSelectPerson(pr.id)}
                                className="font-medium text-slate-800 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                              >
                                {formatShortName(pr)}
                              </button>
                              <button
                                type="button"
                                aria-label={`Убрать ${formatShortName(pr)} из союза`}
                                title="Убрать этого родителя из данного союза"
                                onClick={async () => {
                                  await removePartnerFromUnion(u.id, pr.id);
                                  onChanged();
                                }}
                                className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await detachChildFromUnion(u.id, person.id);
                            onChanged();
                          }}
                          className="text-xs text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0 transition-colors"
                        >
                          Отвязать
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {partnerUnions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Союзы и дети ({partnerUnions.length})
                </div>
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
                  {partnerUnions.map((u) => {
                    const others = u.partnerIds
                      .filter((id) => id !== person.id)
                      .map((id) => peopleMap.get(id))
                      .filter((p): p is Person => Boolean(p));
                    const kids = u.childIds
                      .map((id) => peopleMap.get(id))
                      .filter((p): p is Person => Boolean(p));
                    const attachableKids = allPeople.filter(
                      (p) => !u.partnerIds.includes(p.id) && !u.childIds.includes(p.id)
                    );

                    return (
                      <div
                        key={u.id}
                        className="p-3 text-xs space-y-2 bg-slate-50/40 dark:bg-slate-800/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-semibold text-slate-800 dark:text-slate-100 flex flex-wrap items-center gap-2">
                            {others.length > 0 ? (
                              others.map((o) => (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() => onSelectPerson(o.id)}
                                  className="text-blue-700 dark:text-blue-400 hover:underline"
                                >
                                  {formatShortName(o)}
                                </button>
                              ))
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400 font-normal">
                                Без указания второго родителя
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <select
                              aria-label="Тип союза"
                              value={u.type}
                              onChange={(e) =>
                                void handleUpdateUnionType(u.id, e.target.value as UnionType)
                              }
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                              title={formatUnionType(u.type)}
                            >
                              <option value="marriage">Брак</option>
                              <option value="civil">Гражд.</option>
                              <option value="divorced">Развод</option>
                              <option value="widowed">Вдовец/вдова</option>
                              <option value="other">Другое</option>
                            </select>
                            <button
                              type="button"
                              aria-label="Удалить союз"
                              onClick={() =>
                                setConfirmState({ kind: 'delete-union', unionId: u.id })
                              }
                              className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                              title="Удалить союз"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>Дети:</span>
                          {kids.map((k) => (
                            <span key={k.id} className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onSelectPerson(k.id)}
                                className="text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 font-medium"
                              >
                                {k.firstName}
                              </button>
                              <button
                                type="button"
                                aria-label={`Отвязать ${k.firstName}`}
                                title="Отвязать ребёнка от этого союза"
                                onClick={async () => {
                                  await detachChildFromUnion(u.id, k.id);
                                  onChanged();
                                }}
                                className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          {attachableKids.length > 0 && (
                            <select
                              aria-label="Привязать существующего ребёнка"
                              value=""
                              onChange={async (e) => {
                                if (!e.target.value) return;
                                await attachChildToUnion(u.id, e.target.value);
                                onChanged();
                              }}
                              className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <option value="">+ Привязать ребёнка</option>
                              {attachableKids.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {formatShortName(c)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Archive Tabs Bar */}
          <section className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
            <div
              role="tablist"
              aria-label="Разделы личного архива"
              className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 -mx-1 px-1"
            >
              {(
                [
                  ['bio', 'Биография', BookOpen, 0],
                  ['events', 'События', Calendar, personEvents.length],
                  ['gallery', 'Галерея', Camera, photos.length],
                  ['audio', 'Голос', Mic, audioItems.length],
                  ['docs', 'Документы', FileText, documents.length],
                ] as const
              ).map(([key, label, Icon, count]) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-3 py-2.5 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap border-b-2 -mb-px transition-colors ${
                      active
                        ? 'border-blue-700 dark:border-blue-400 text-blue-700 dark:text-blue-400'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                    {count > 0 && (
                      <span className="tabular-nums text-[11px] opacity-75">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            {tab === 'bio' && (
              <div className="space-y-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Биографическая информация
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Заметки о жизни, работе, местах проживания и воспоминания семьи.
                  </p>
                </div>
                <textarea
                  rows={6}
                  value={biography}
                  onChange={(e) => setBiography(e.target.value)}
                  onBlur={() => void handleSave()}
                  placeholder="Начните вводить текст биографии..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    void handleQuickDropFiles(e.dataTransfer.files);
                  }}
                  className={`rounded-xl border border-dashed px-4 py-4 flex items-center justify-between gap-3 transition-colors ${
                    dragActive
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30'
                  }`}
                >
                  <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>Перетащите сюда фото, аудиозапись или документ</span>
                  </div>
                  <label className="cursor-pointer px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 shrink-0 whitespace-nowrap transition-colors">
                    Выбрать
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleQuickDropFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            )}

            {tab === 'events' && (
              <EventsTab personId={person.id} events={personEvents} onChanged={onChanged} />
            )}

            {tab === 'gallery' && (
              <GalleryTab
                person={person}
                allPeople={allPeople}
                photos={photos}
                onChanged={onChanged}
              />
            )}

            {tab === 'audio' && (
              <AudioVaultTab
                personId={person.id}
                audioItems={audioItems}
                onChanged={onChanged}
              />
            )}

            {tab === 'docs' && (
              <DocumentsVaultTab
                personId={person.id}
                documents={documents}
                onChanged={onChanged}
              />
            )}
          </section>
        </div>
      </aside>

      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.kind === 'delete-person'
            ? 'Удалить персону?'
            : 'Удалить союз?'
        }
        message={
          confirmState?.kind === 'delete-person'
            ? `Персона «${formatFullName(person)}» и все её личные файлы будут удалены из локального архива.`
            : 'Связь союза будет удалена, но сами персоны останутся в древе.'
        }
        confirmLabel="Удалить"
        tone="danger"
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmState(null)}
      />
    </>
  );
}
