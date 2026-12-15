import { useEffect, useMemo, useState } from 'react';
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
import { db, createId } from '../../db/database';
import {
  attachChildToUnion,
  deletePersonAndCleanUnions,
  detachChildFromUnion,
  removePartnerFromUnion,
  setFocalPerson,
  type RelationKind,
} from '../../db/actions';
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
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [dragActive, setDragActive] = useState(false);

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

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  useEffect(() => {
    const item = allMedia.find((m) => m.id === person.avatarMediaId);
    if (!item) {
      setAvatarUrl(null);
      return;
    }
    const url = URL.createObjectURL(item.blob);
    setAvatarUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [person.avatarMediaId, allMedia]);

  const peopleMap = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  const partnerUnions = useMemo(
    () => allUnions.filter((u) => u.partnerIds.includes(person.id)),
    [allUnions, person.id]
  );

  const parentUnions = useMemo(
    () => allUnions.filter((u) => u.childIds.includes(person.id)),
    [allUnions, person.id]
  );

  const handleSave = async () => {
    await db.people.update(person.id, {
      lastName: lastName.trim(),
      firstName: firstName.trim() || 'Без имени',
      patronymic: patronymic.trim(),
      birthLastName: birthLastName.trim(),
      gender,
      isLiving,
      birthDate,
      birthPlace: birthPlace.trim(),
      deathDate: isLiving ? undefined : deathDate,
      deathPlace: isLiving ? '' : deathPlace.trim(),
      note: note.slice(0, 140),
      biography,
      updatedAt: Date.now(),
    });
    setSavedPulse(true);
    setTimeout(() => setSavedPulse(false), 1500);
    onChanged();
  };

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    const id = createId('m');
    await db.media.add({
      id,
      personIds: [person.id],
      kind: 'photo',
      title: `Портрет: ${formatShortName(person)}`,
      mimeType: file.type || 'image/jpeg',
      fileName: file.name,
      size: file.size,
      blob: file,
      createdAt: Date.now(),
    });
    await db.people.update(person.id, { avatarMediaId: id, updatedAt: Date.now() });
    onChanged();
  };

  const handleQuickDropFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const kind = file.type.startsWith('image/')
        ? 'photo'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'document';
      await db.media.add({
        id: createId('m'),
        personIds: [person.id],
        kind,
        title: file.name.replace(/\.[^.]+$/, ''),
        category: kind === 'document' ? 'Прикреплённый файл' : undefined,
        mimeType: file.type || 'application/octet-stream',
        fileName: file.name,
        size: file.size,
        blob: file,
        createdAt: Date.now(),
      });
    }
    onChanged();
  };

  const handleDeletePerson = async () => {
    if (allPeople.length <= 1) {
      window.alert('Нельзя удалить единственную персону в древе.');
      return;
    }
    if (!window.confirm(`Удалить персону «${formatFullName(person)}» и все её личные файлы?`)) {
      return;
    }
    await deletePersonAndCleanUnions(person.id);
    onClose();
    onChanged();
  };

  const handleUpdateUnionType = async (unionId: string, type: UnionType) => {
    await db.unions.update(unionId, { type, updatedAt: Date.now() });
    onChanged();
  };

  const handleDeleteUnion = async (unionId: string) => {
    if (!window.confirm('Удалить эту связь союза/брака? Персоны останутся в древе.')) return;
    await db.unions.delete(unionId);
    onChanged();
  };

  return (
    <aside className="w-full max-w-[560px] h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col z-30">
      {/* Drawer Header */}
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <label className="relative w-14 h-14 rounded-2xl border-2 border-blue-200 bg-blue-50 text-blue-700 font-bold flex items-center justify-center overflow-hidden cursor-pointer shrink-0 group">
            {avatarUrl ? (
              <img src={avatarUrl} alt={person.firstName} className="w-full h-full object-cover" />
            ) : (
              <span>{getInitials(person)}</span>
            )}
            <div className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
              <Camera className="w-4 h-4 text-white" />
            </div>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
            />
          </label>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {formatFullName(person)}
            </h2>
            <div className="flex items-center gap-2 mt-0.5">
              {kinshipLabel && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">
                  {kinshipLabel}
                </span>
              )}
              {!isFocal && (
                <button
                  type="button"
                  onClick={async () => {
                    await setFocalPerson(person.id);
                    onChanged();
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-blue-600 flex items-center gap-1"
                >
                  <UserCircle2 className="w-3.5 h-3.5" /> Сделать центром
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleDeletePerson}
            title="Удалить персону"
            className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Закрыть панель"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* Core Russian Identity Form */}
        <section className="space-y-3">
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Фамилия</label>
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Имя</label>
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Отчество</label>
              <input
                value={patronymic}
                onChange={(e) => setPatronymic(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Фамилия при рождении
              </label>
              <input
                value={birthLastName}
                onChange={(e) => setBirthLastName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Пол</label>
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
                    className={`py-2 rounded-xl text-xs font-semibold border transition ${
                      gender === g
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Жив / Умер</label>
              <select
                value={isLiving ? 'alive' : 'dead'}
                onChange={(e) => setIsLiving(e.target.value === 'alive')}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
              >
                <option value="alive">Жив(а)</option>
                <option value="dead">Умер(ла)</option>
              </select>
            </div>
          </div>

          <FuzzyDateInput label="Дата рождения" value={birthDate} onChange={setBirthDate} />

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Место рождения</label>
            <input
              value={birthPlace}
              onChange={(e) => setBirthPlace(e.target.value)}
              placeholder="Напр.: Йорданешть / Москва"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {!isLiving && (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
              <FuzzyDateInput label="Дата смерти" value={deathDate} onChange={setDeathDate} />
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Место смерти / захоронения
                </label>
                <input
                  value={deathPlace}
                  onChange={(e) => setDeathPlace(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-600">Примечание</label>
              <span className="text-[11px] text-slate-400">{note.length}/140</span>
            </div>
            <input
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Например: Родной Дедушка."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDuplicates(findPotentialDuplicates(person, allPeople))}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-violet-600 to-orange-500 text-white hover:opacity-95 flex items-center gap-1.5 shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Проверить совпадения
            </button>

            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 flex items-center gap-1.5 shadow-xs"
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
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs space-y-1.5">
              {duplicates.length === 0 ? (
                <div className="text-emerald-700 font-medium">
                  Потенциальных дубликатов в древе не найдено.
                </div>
              ) : (
                <>
                  <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Найдены похожие персоны:
                  </div>
                  {duplicates.map((m) => (
                    <button
                      key={m.person.id}
                      type="button"
                      onClick={() => onSelectPerson(m.person.id)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 hover:bg-amber-100/50 flex items-center justify-between"
                    >
                      <span className="font-semibold text-slate-800">
                        {formatFullName(m.person)}
                      </span>
                      <span className="text-[11px] text-amber-700">{m.reasons.join(', ')}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </section>

        {/* Family Links: Parents + Unions & Children */}
        <section className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              Родственные связи
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onQuickAdd(person.id, 'parent')}
                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium hover:bg-blue-50 flex items-center gap-1"
              >
                <UserPlus className="w-3 h-3" /> Родитель
              </button>
              <button
                type="button"
                onClick={() => onQuickAdd(person.id, 'spouse')}
                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium hover:bg-rose-50 flex items-center gap-1"
              >
                <Heart className="w-3 h-3 text-rose-500" /> Брак
              </button>
              <button
                type="button"
                onClick={() => onQuickAdd(person.id, 'child')}
                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium hover:bg-sky-50 flex items-center gap-1"
              >
                <Baby className="w-3 h-3 text-sky-500" /> Ребёнок
              </button>
            </div>
          </div>

          {/* Parents block (so accidental/duplicate parents can be inspected or unlinked) */}
          {parentUnions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">Родители:</div>
              {parentUnions.map((u) => {
                const parents = u.partnerIds
                  .map((id) => peopleMap.get(id))
                  .filter((p): p is Person => Boolean(p));
                return (
                  <div
                    key={u.id}
                    className="rounded-xl bg-white border border-slate-200 px-2.5 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {parents.map((pr) => (
                        <span
                          key={pr.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectPerson(pr.id)}
                            className="font-medium hover:text-blue-600"
                          >
                            {formatShortName(pr)} ({pr.gender === 'F' ? 'Ж' : pr.gender === 'M' ? 'М' : '?'})
                          </button>
                          <button
                            type="button"
                            title="Убрать этого родителя из данного союза"
                            onClick={async () => {
                              await removePartnerFromUnion(u.id, pr.id);
                              onChanged();
                            }}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      title="Отвязать от этой пары родителей"
                      onClick={async () => {
                        await detachChildFromUnion(u.id, person.id);
                        onChanged();
                      }}
                      className="text-[11px] text-slate-400 hover:text-rose-600 shrink-0"
                    >
                      Отвязать
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Partner Unions & Children */}
          {partnerUnions.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-500">
                Браки / союзы и дети ({partnerUnions.length}):
              </div>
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
                    className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-slate-800 flex flex-wrap items-center gap-1.5">
                        {others.length > 0 ? (
                          others.map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => onSelectPerson(o.id)}
                              className="text-blue-600 hover:underline"
                            >
                              {formatShortName(o)}
                            </button>
                          ))
                        ) : (
                          <span className="text-slate-500">Без указания второго родителя</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <select
                          value={u.type}
                          onChange={(e) => handleUpdateUnionType(u.id, e.target.value as UnionType)}
                          className="rounded-lg border border-slate-200 px-1.5 py-0.5 text-[11px] bg-slate-50"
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
                          onClick={() => handleDeleteUnion(u.id)}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          title="Удалить союз"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span>Дети:</span>
                      {kids.map((k) => (
                        <span
                          key={k.id}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectPerson(k.id)}
                            className="hover:text-blue-700 font-medium"
                          >
                            {k.firstName}
                          </button>
                          <button
                            type="button"
                            title="Отвязать ребёнка от этого союза"
                            onClick={async () => {
                              await detachChildFromUnion(u.id, k.id);
                              onChanged();
                            }}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      {attachableKids.length > 0 && (
                        <select
                          value=""
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            await attachChildToUnion(u.id, e.target.value);
                            onChanged();
                          }}
                          className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600"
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
          )}
        </section>

        {/* Archive Tabs Bar */}
        <section className="space-y-4 pt-1">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200">
            {(
              [
                ['bio', 'Биография', BookOpen, 0],
                ['events', 'События', Calendar, personEvents.length],
                ['gallery', 'Галерея', Camera, photos.length],
                ['audio', 'Голос', Mic, audioItems.length],
                ['docs', 'Документы', FileText, documents.length],
              ] as const
            ).map(([key, label, Icon, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition ${
                  tab === key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
                {count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] ${
                      tab === key ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === 'bio' && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Биографическая информация</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Заметки о жизни, работе, местах проживания, характере и воспоминания семьи.
                </p>
              </div>
              <textarea
                rows={7}
                value={biography}
                onChange={(e) => setBiography(e.target.value)}
                onBlur={handleSave}
                placeholder="Начните вводить текст биографии..."
                className="w-full rounded-2xl border border-slate-200 p-3.5 text-sm leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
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
                  handleQuickDropFiles(e.dataTransfer.files);
                }}
                className={`rounded-2xl border-2 border-dashed px-4 py-5 flex items-center justify-between gap-3 transition ${
                  dragActive
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-blue-300/80 bg-slate-50/70'
                }`}
              >
                <div className="flex items-center gap-3 text-xs text-slate-600">
                  <Upload className="w-5 h-5 text-slate-400 shrink-0" />
                  <span>Перетащите сюда фото, аудиозапись голоса или скан документа</span>
                </div>
                <label className="cursor-pointer px-3.5 py-2 rounded-xl bg-slate-200/80 hover:bg-slate-200 text-xs font-semibold text-slate-800 shrink-0">
                  Выбрать
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => handleQuickDropFiles(e.target.files)}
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
  );
}
