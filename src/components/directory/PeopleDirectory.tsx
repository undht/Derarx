import { useMemo, useState } from 'react';
import { ArrowUpDown, FolderOpen, GitFork, Search } from 'lucide-react';
import type { MediaItem, Person } from '../../types/family';
import { formatFullName, formatLifespan } from '../../engine/formatters';

interface PeopleDirectoryProps {
  people: Person[];
  mediaItems: MediaItem[];
  kinshipMap: Map<string, string>;
  selectedPersonId: string | null;
  onJumpToTree: (personId: string) => void;
  onOpenProfile: (personId: string) => void;
}

type QuickFilter = 'all' | 'living' | 'missing_birth' | 'missing_photo';
type SortKey = 'name' | 'birth' | 'place';

export function PeopleDirectory({
  people,
  mediaItems,
  kinshipMap,
  selectedPersonId,
  onJumpToTree,
  onOpenProfile,
}: PeopleDirectoryProps) {
  const [query, setQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);

  const mediaCountByPerson = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of mediaItems) {
      for (const pid of m.personIds) {
        map.set(pid, (map.get(pid) ?? 0) + 1);
      }
    }
    return map;
  }, [mediaItems]);

  const counts = useMemo(
    () => ({
      all: people.length,
      living: people.filter((p) => p.isLiving).length,
      missing_birth: people.filter((p) => !p.birthDate?.year).length,
      missing_photo: people.filter((p) => !p.avatarMediaId).length,
    }),
    [people]
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = people.filter((p) => {
      if (quickFilter === 'living' && !p.isLiving) return false;
      if (quickFilter === 'missing_birth' && p.birthDate?.year) return false;
      if (quickFilter === 'missing_photo' && p.avatarMediaId) return false;
      if (!q) return true;
      const hay = `${formatFullName(p)} ${p.birthLastName} ${p.birthPlace} ${p.note} ${
        kinshipMap.get(p.id) ?? ''
      }`.toLowerCase();
      return hay.includes(q);
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = formatFullName(a).localeCompare(formatFullName(b), 'ru');
      } else if (sortKey === 'birth') {
        cmp = (a.birthDate?.year ?? 9999) - (b.birthDate?.year ?? 9999);
      } else {
        cmp = (a.birthPlace || 'яяя').localeCompare(b.birthPlace || 'яяя', 'ru');
      }
      return sortAsc ? cmp : -cmp;
    });

    return filtered;
  }, [people, query, quickFilter, sortKey, sortAsc, kinshipMap]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[#f4f6f9] dark:bg-[#0b1120] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Реестр персон архива
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Показано {rows.length} из {people.length} · 100% локально в браузере
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
              {(
                [
                  ['all', `Все (${counts.all})`],
                  ['living', `Живые (${counts.living})`],
                  ['missing_birth', `Без года (${counts.missing_birth})`],
                  ['missing_photo', `Без фото (${counts.missing_photo})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuickFilter(key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                    quickFilter === key
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Фильтр по ФИО, девичьей фамилии, городу, родству..."
            aria-label="Фильтр реестра персон"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      ФИО
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Родство</th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('birth')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Годы жизни
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 hidden md:table-cell">
                    <button
                      type="button"
                      onClick={() => toggleSort('place')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      Место рождения
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right hidden sm:table-cell">Файлы</th>
                  <th className="py-2.5 px-4 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-10 text-center text-sm text-slate-400 dark:text-slate-500"
                    >
                      По выбранному фильтру персон не найдено.
                    </td>
                  </tr>
                ) : (
                  rows.map((p) => {
                    const kinship = kinshipMap.get(p.id) ?? '—';
                    const fileCount = mediaCountByPerson.get(p.id) ?? 0;
                    const isSelected = p.id === selectedPersonId;
                    return (
                      <tr
                        key={p.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(p.id)}
                            className="text-left group"
                          >
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400">
                              {formatFullName(p)}
                            </div>
                            {p.birthLastName && p.birthLastName !== p.lastName && (
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                урожд. {p.birthLastName}
                              </div>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                          {kinship}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatLifespan(p) || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-400 hidden md:table-cell">
                          {p.birthPlace || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                          {fileCount}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onJumpToTree(p.id)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition-colors"
                              title="Показать на древе"
                            >
                              <GitFork className="w-3.5 h-3.5" />
                              На древе
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenProfile(p.id)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 inline-flex items-center gap-1 transition-colors"
                              title="Открыть анкету"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              Анкета
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
