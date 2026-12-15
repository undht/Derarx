import { useEffect, useMemo, useState } from 'react';
import { X, UserPlus, HeartHandshake, Search, AlertTriangle, Users } from 'lucide-react';
import type { Gender, Person, Union, UnionType } from '../../types/family';
import { addNewRelative, linkExistingPeople, type RelationKind } from '../../db/actions';
import { formatFullName, formatShortName, formatUnionType } from '../../engine/formatters';

interface AddRelationModalProps {
  targetPerson: Person;
  initialRelation: RelationKind;
  allPeople: Person[];
  allUnions: Union[];
  onClose: () => void;
  onSaved: (newPersonId?: string) => void;
}

const RELATION_TITLES: Record<RelationKind, string> = {
  parent: 'Добавить родителя',
  spouse: 'Добавить супруга / партнёра',
  child: 'Добавить ребёнка',
  sibling: 'Добавить брата / сестру',
};

export function AddRelationModal({
  targetPerson,
  initialRelation,
  allPeople,
  allUnions,
  onClose,
  onSaved,
}: AddRelationModalProps) {
  const [relation, setRelation] = useState<RelationKind>(initialRelation);
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const peopleMap = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);

  const targetPartnerUnions = useMemo(
    () => allUnions.filter((u) => u.partnerIds.includes(targetPerson.id)),
    [allUnions, targetPerson.id]
  );

  const singleParentUnionWithKids = useMemo(
    () =>
      targetPartnerUnions.find((u) => u.partnerIds.length === 1 && u.childIds.length > 0) ?? null,
    [targetPartnerUnions]
  );

  const targetParentUnions = useMemo(
    () => allUnions.filter((u) => u.childIds.includes(targetPerson.id)),
    [allUnions, targetPerson.id]
  );

  const currentParents = useMemo(() => {
    const ids = new Set<string>();
    for (const u of targetParentUnions) {
      for (const pid of u.partnerIds) ids.add(pid);
    }
    return [...ids]
      .map((id) => peopleMap.get(id))
      .filter((p): p is Person => Boolean(p));
  }, [targetParentUnions, peopleMap]);

  const siblings = useMemo(() => {
    const sibIds = new Set<string>();
    for (const u of targetParentUnions) {
      for (const cid of u.childIds) {
        if (cid !== targetPerson.id) sibIds.add(cid);
      }
    }
    return [...sibIds]
      .map((id) => peopleMap.get(id))
      .filter((p): p is Person => Boolean(p));
  }, [targetParentUnions, targetPerson.id, peopleMap]);

  const singleParentUnionOfTarget = useMemo(
    () => targetParentUnions.find((u) => u.partnerIds.length === 1) ?? null,
    [targetParentUnions]
  );

  const defaultGenderForRelation = (rel: RelationKind): Gender => {
    if (rel === 'parent') {
      const hasMale = currentParents.some((p) => p.gender === 'M');
      const hasFemale = currentParents.some((p) => p.gender === 'F');
      if (hasMale && !hasFemale) return 'F';
      if (hasFemale && !hasMale) return 'M';
      return 'F';
    }
    if (rel === 'spouse') {
      return targetPerson.gender === 'M' ? 'F' : 'M';
    }
    return 'M';
  };

  const [lastName, setLastName] = useState(
    initialRelation === 'child' || initialRelation === 'sibling' || initialRelation === 'parent'
      ? targetPerson.lastName
      : ''
  );
  const [firstName, setFirstName] = useState('');
  const [patronymic, setPatronymic] = useState('');
  const [birthLastName, setBirthLastName] = useState('');
  const [gender, setGender] = useState<Gender>(() => defaultGenderForRelation(initialRelation));
  const [birthYear, setBirthYear] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [isLiving, setIsLiving] = useState(true);
  const [note, setNote] = useState('');

  const [unionType, setUnionType] = useState<UnionType>('marriage');
  const [selectedUnionId, setSelectedUnionId] = useState<string>('');
  const [joinExistingUnionId, setJoinExistingUnionId] = useState<string>(
    initialRelation === 'spouse' && singleParentUnionWithKids ? singleParentUnionWithKids.id : ''
  );
  const [parentUnionId, setParentUnionId] = useState<string>(
    singleParentUnionOfTarget ? singleParentUnionOfTarget.id : 'new'
  );
  const [sharedSiblingIds, setSharedSiblingIds] = useState<string[]>(() =>
    siblings.map((s) => s.id)
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setGender(defaultGenderForRelation(relation));
    setFormError('');
    if (relation === 'spouse') {
      setJoinExistingUnionId(singleParentUnionWithKids ? singleParentUnionWithKids.id : '');
    } else if (relation === 'parent') {
      setParentUnionId(singleParentUnionOfTarget ? singleParentUnionOfTarget.id : 'new');
      setSharedSiblingIds(siblings.map((s) => s.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relation]);

  const candidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPeople
      .filter((p) => p.id !== targetPerson.id)
      .filter((p) => !q || formatFullName(p).toLowerCase().includes(q));
  }, [allPeople, targetPerson.id, searchQuery]);

  const describeUnion = (u: Union) => {
    const others = u.partnerIds
      .filter((id) => id !== targetPerson.id)
      .map((id) => peopleMap.get(id))
      .filter((p): p is Person => Boolean(p))
      .map((p) => formatShortName(p));
    const kids = u.childIds
      .map((id) => peopleMap.get(id)?.firstName)
      .filter(Boolean);

    if (others.length === 0 && kids.length > 0) {
      return `Общие дети: ${kids.join(', ')} (станет вторым родителем)`;
    }
    const label = others.length > 0 ? others.join(' + ') : 'Без второго партнёра';
    return `${label} (${formatUnionType(u.type)})`;
  };

  const describeParentUnion = (u: Union) => {
    const partners = u.partnerIds
      .map((id) => peopleMap.get(id))
      .filter((p): p is Person => Boolean(p))
      .map((p) => formatShortName(p));
    const kids = u.childIds
      .map((id) => peopleMap.get(id)?.firstName)
      .filter(Boolean);
    return `В пару к: ${partners.join(' + ')}${kids.length > 1 ? ` (дети: ${kids.join(', ')})` : ''}`;
  };

  const toggleSibling = (id: string) => {
    setSharedSiblingIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (mode === 'existing') {
      if (!selectedExistingId || relation === 'sibling') {
        setFormError('Выберите персону из списка.');
        return;
      }
    } else {
      if (!firstName.trim()) {
        setFormError('Укажите имя персоны.');
        return;
      }
      if (birthYear.trim()) {
        const y = Number(birthYear);
        if (!Number.isInteger(y) || y < 1000 || y > 2100) {
          setFormError('Укажите корректный год рождения (от 1000 до 2100).');
          return;
        }
      }
    }

    setSaving(true);
    try {
      if (mode === 'existing') {
        await linkExistingPeople(targetPerson.id, selectedExistingId, relation as 'parent' | 'spouse' | 'child', {
          unionType,
          unionId: selectedUnionId || undefined,
          addToExistingUnionId: joinExistingUnionId || undefined,
          parentUnionId: relation === 'parent' ? parentUnionId : undefined,
          sharedSiblingIds: relation === 'parent' ? sharedSiblingIds : undefined,
        });
        onSaved(selectedExistingId);
      } else {
        const created = await addNewRelative(
          targetPerson.id,
          relation,
          {
            firstName: firstName.trim(),
            lastName,
            patronymic,
            birthLastName,
            gender,
            isLiving,
            birthYear: birthYear.trim() ? Number(birthYear) : undefined,
            birthPlace,
            note,
          },
          {
            unionType,
            unionId: selectedUnionId || undefined,
            addToExistingUnionId: joinExistingUnionId || undefined,
            parentUnionId: relation === 'parent' ? parentUnionId : undefined,
            sharedSiblingIds: relation === 'parent' ? sharedSiblingIds : undefined,
          }
        );
        onSaved(created.id);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Не удалось сохранить связь.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-relation-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="add-relation-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {RELATION_TITLES[relation]}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Для персоны:{' '}
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {formatFullName(targetPerson)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Relation Type Selector */}
        <div className="px-6 pt-4 flex gap-1.5 flex-wrap">
          {(['parent', 'spouse', 'child', 'sibling'] as RelationKind[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRelation(r);
                if (r === 'sibling') setMode('new');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                relation === r
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {r === 'parent'
                ? 'Родитель'
                : r === 'spouse'
                  ? 'Супруг(а) / Партнёр'
                  : r === 'child'
                    ? 'Ребёнок'
                    : 'Брат / Сестра'}
            </button>
          ))}
        </div>

        {/* Mode Switch */}
        {relation !== 'sibling' && (
          <div className="px-6 pt-3">
            <div className="grid grid-cols-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('new');
                  setFormError('');
                }}
                className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'new'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Создать новую персону
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('existing');
                  setFormError('');
                }}
                className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <HeartHandshake className="w-3.5 h-3.5" />
                Выбрать из древа
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4 max-h-[72vh] overflow-y-auto">
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {formError}
            </div>
          )}

          {relation === 'parent' && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-3">
              {mode === 'new' && (
                <div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Кто это?
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setGender('F')}
                      className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        gender === 'F'
                          ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Мать (Ж)
                    </button>
                    <button
                      type="button"
                      onClick={() => setGender('M')}
                      className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        gender === 'M'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Отец (М)
                    </button>
                  </div>
                </div>
              )}

              {currentParents.length >= 2 && (
                <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 p-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    У <strong>{targetPerson.firstName}</strong> уже указаны родители:{' '}
                    <strong>{currentParents.map((p) => formatShortName(p)).join(', ')}</strong>.
                  </div>
                </div>
              )}

              {targetParentUnions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Связь с текущим родителем
                  </label>
                  <select
                    value={parentUnionId}
                    onChange={(e) => setParentUnionId(e.target.value)}
                    className={inputCls}
                  >
                    {targetParentUnions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {describeParentUnion(u)}
                      </option>
                    ))}
                    <option value="new">Отдельный родитель (без пары / приёмный)</option>
                  </select>
                </div>
              )}

              {siblings.length > 0 && (
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-blue-600" />
                    Общий родитель также для братьев и сестёр:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {siblings.map((sib) => {
                      const checked = sharedSiblingIds.includes(sib.id);
                      return (
                        <label
                          key={sib.id}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border flex items-center gap-1.5 transition-colors ${
                            checked
                              ? 'bg-white dark:bg-slate-900 border-blue-500 text-blue-900 dark:text-blue-200'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSibling(sib.id)}
                            className="accent-blue-700"
                          />
                          {formatShortName(sib)}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {relation === 'spouse' && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Тип союза
                  </label>
                  <select
                    value={unionType}
                    onChange={(e) => setUnionType(e.target.value as UnionType)}
                    className={inputCls}
                  >
                    <option value="marriage">Официальный брак</option>
                    <option value="civil">Гражданский брак</option>
                    <option value="divorced">Развод</option>
                    <option value="widowed">Вдовец / Вдова</option>
                    <option value="other">Другое</option>
                  </select>
                </div>
                {targetPartnerUnions.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Привязка к союзу / детям
                    </label>
                    <select
                      value={joinExistingUnionId}
                      onChange={(e) => setJoinExistingUnionId(e.target.value)}
                      className={inputCls}
                    >
                      {targetPartnerUnions.map((u) => (
                        <option key={u.id} value={u.id}>
                          {describeUnion(u)}
                        </option>
                      ))}
                      <option value="">Создать отдельный новый брак</option>
                    </select>
                  </div>
                )}
              </div>
              {singleParentUnionWithKids && joinExistingUnionId === singleParentUnionWithKids.id && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  Супруг(а) автоматически станет вторым родителем для общих детей (
                  {singleParentUnionWithKids.childIds
                    .map((id) => peopleMap.get(id)?.firstName)
                    .filter(Boolean)
                    .join(', ')}
                  ).
                </p>
              )}
            </div>
          )}

          {relation === 'child' && targetPartnerUnions.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                От какого союза / брака
              </label>
              <select
                value={selectedUnionId}
                onChange={(e) => setSelectedUnionId(e.target.value)}
                className={inputCls}
              >
                <option value="">Автоматически (или отдельный родитель)</option>
                {targetPartnerUnions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {describeUnion(u)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'existing' ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Поиск персоны в древе по ФИО..."
                  className={`${inputCls} pl-9`}
                />
              </div>
              <div className="max-h-52 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {candidates.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">Никого не найдено</div>
                ) : (
                  candidates.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setSelectedExistingId(p.id)}
                      className={`w-full text-left px-3.5 py-2.5 text-sm flex items-center justify-between transition-colors ${
                        selectedExistingId === p.id
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-semibold'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>{formatFullName(p)}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        {p.birthDate?.year ? `р. ${p.birthDate.year}` : ''}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="rel-lastname"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Фамилия
                  </label>
                  <input
                    id="rel-lastname"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Соколов"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label
                    htmlFor="rel-firstname"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Имя *
                  </label>
                  <input
                    id="rel-firstname"
                    autoFocus
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="Имя"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label
                    htmlFor="rel-patronymic"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Отчество
                  </label>
                  <input
                    id="rel-patronymic"
                    value={patronymic}
                    onChange={(e) => setPatronymic(e.target.value)}
                    placeholder="Отчество"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="rel-birth-lastname"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Фамилия при рождении
                  </label>
                  <input
                    id="rel-birth-lastname"
                    value={birthLastName}
                    onChange={(e) => setBirthLastName(e.target.value)}
                    placeholder="Девичья фамилия"
                    className={inputCls}
                  />
                </div>
                <div>
                  <div className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Пол
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['M', 'М'],
                        ['F', 'Ж'],
                        ['U', '?'],
                      ] as const
                    ).map(([g, label]) => (
                      <button
                        type="button"
                        key={g}
                        onClick={() => setGender(g)}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          gender === g
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="rel-year"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Год рождения
                  </label>
                  <input
                    id="rel-year"
                    type="number"
                    min={1000}
                    max={2100}
                    value={birthYear}
                    onChange={(e) => setBirthYear(e.target.value)}
                    placeholder="1978"
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="rel-place"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Место рождения
                  </label>
                  <input
                    id="rel-place"
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    placeholder="Город / село"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label
                    htmlFor="rel-status"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Статус
                  </label>
                  <select
                    id="rel-status"
                    value={isLiving ? 'alive' : 'dead'}
                    onChange={(e) => setIsLiving(e.target.value === 'alive')}
                    className={inputCls}
                  >
                    <option value="alive">Жив(а)</option>
                    <option value="dead">Умер(ла)</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="rel-note"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Примечание
                </label>
                <input
                  id="rel-note"
                  maxLength={140}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Например: Младший брат"
                  className={inputCls}
                />
              </div>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving || (mode === 'existing' && !selectedExistingId)}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40 transition-colors"
            >
              {saving ? 'Сохранение...' : mode === 'existing' ? 'Связать в древе' : 'Добавить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
