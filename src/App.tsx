import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  Download,
  GitFork,
  List,
  Sun,
  Moon,
  X,
} from 'lucide-react';
import { db, ensureInitialTree } from './db/database';
import { loadDemoFamily, type RelationKind } from './db/actions';
import type { LifeEvent, MediaItem, Person, Union, ViewFilters } from './types/family';
import { computeFilterCounts, getVisiblePersonIds } from './engine/filters';
import { computeTreeLayout } from './engine/layout';
import { formatFullName } from './engine/formatters';
import { buildGraphIndex, computeAllKinshipLabels } from './engine/kinship';
import { TreeCanvas } from './components/canvas/TreeCanvas';
import { PeopleDirectory } from './components/directory/PeopleDirectory';
import { FilterPanel } from './components/layout/FilterPanel';
import { AddRelationModal } from './components/modals/AddRelationModal';
import { ProfileDrawer } from './components/profile/ProfileDrawer';
import { ExportPrintModal } from './components/modals/ExportPrintModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';

type ViewMode = 'tree' | 'list';
type ThemeMode = 'light' | 'dark';

function readInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem('drevo-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [treeTitle, setTreeTitle] = useState('Семейное древо');
  const [people, setPeople] = useState<Person[]>([]);
  const [unions, setUnions] = useState<Union[]>([]);
  const [events, setEvents] = useState<LifeEvent[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);

  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [demoConfirmOpen, setDemoConfirmOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [focusRequestId, setFocusRequestId] = useState(0);
  const [fitAllRequestId, setFitAllRequestId] = useState(0);

  const [searchText, setSearchText] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [addModal, setAddModal] = useState<{
    person: Person;
    relation: RelationKind;
  } | null>(null);

  const [filters, setFilters] = useState<ViewFilters>({
    focalPersonId: null,
    maxGenerations: 7,
    bloodline: 'all',
    showPhotos: true,
    showDates: true,
    showMediaBadges: true,
  });

  // Sync dark mode class & localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('drevo-theme', theme);
    } catch {
      // Ignore restricted storage contexts
    }
  }, [theme]);

  // Global search shortcut (Ctrl/Cmd+K or /)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (!isEditing && e.key === '/' && !exportOpen && !addModal) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportOpen, addModal]);

  const reloadData = useCallback(async () => {
    const root = await ensureInitialTree();
    const [allP, allU, allE, allM, meta] = await Promise.all([
      db.people.toArray(),
      db.unions.toArray(),
      db.events.toArray(),
      db.media.toArray(),
      db.meta.get('main'),
    ]);
    setPeople(allP);
    setUnions(allU);
    setEvents(allE);
    setMediaItems(allM);
    if (meta?.title) setTreeTitle(meta.title);

    setFilters((prev) => {
      const preferredFocal =
        meta?.focalPersonId && allP.some((p) => p.id === meta.focalPersonId)
          ? meta.focalPersonId
          : prev.focalPersonId && allP.some((p) => p.id === prev.focalPersonId)
            ? prev.focalPersonId
            : root.id;
      return { ...prev, focalPersonId: preferredFocal };
    });

    setSelectedPersonId((prev) =>
      prev && allP.some((p) => p.id === prev) ? prev : meta?.focalPersonId ?? root.id
    );
  }, []);

  useEffect(() => {
    void reloadData();
  }, [reloadData]);

  // Shared graph index & single-pass O(V+E) kinship computation
  const graphIndex = useMemo(() => buildGraphIndex(people, unions), [people, unions]);

  const kinshipMap = useMemo(
    () => computeAllKinshipLabels(graphIndex, filters.focalPersonId),
    [graphIndex, filters.focalPersonId]
  );

  const visibleIds = useMemo(
    () =>
      getVisiblePersonIds(
        people,
        unions,
        filters.focalPersonId,
        filters.bloodline,
        filters.maxGenerations,
        graphIndex
      ),
    [people, unions, filters.focalPersonId, filters.bloodline, filters.maxGenerations, graphIndex]
  );

  const filterCounts = useMemo(
    () => computeFilterCounts(people, unions, filters, graphIndex),
    [people, unions, filters, graphIndex]
  );

  const layout = useMemo(
    () => computeTreeLayout(people, unions, visibleIds, filters.focalPersonId),
    [people, unions, visibleIds, filters.focalPersonId]
  );

  const selectedPerson = useMemo(
    () => people.find((p) => p.id === selectedPersonId) ?? null,
    [people, selectedPersonId]
  );

  // Pre-indexed deep archive search across profiles, events, and transcriptions
  const searchIndex = useMemo(() => {
    const extraByPerson = new Map<string, string[]>();
    const append = (pid: string, text: string) => {
      const arr = extraByPerson.get(pid);
      if (arr) arr.push(text);
      else extraByPerson.set(pid, [text]);
    };
    for (const m of mediaItems) {
      const txt = `${m.title} ${m.category ?? ''} ${m.transcription ?? ''}`;
      for (const pid of m.personIds) append(pid, txt);
    }
    for (const ev of events) {
      append(ev.personId, `${ev.title} ${ev.place ?? ''} ${ev.description ?? ''}`);
    }
    return people.map((p) => ({
      person: p,
      haystack: `${formatFullName(p)} ${p.birthLastName} ${p.birthPlace} ${p.deathPlace} ${
        p.note
      } ${p.biography} ${(extraByPerson.get(p.id) ?? []).join(' ')}`.toLowerCase(),
    }));
  }, [people, mediaItems, events]);

  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    const matches: Person[] = [];
    for (const entry of searchIndex) {
      if (entry.haystack.includes(q)) {
        matches.push(entry.person);
        if (matches.length >= 8) break;
      }
    }
    return matches;
  }, [searchIndex, searchText]);

  const executeLoadDemo = useCallback(async () => {
    setDemoConfirmOpen(false);
    const focalId = await loadDemoFamily();
    setFilters((prev) => ({ ...prev, focalPersonId: focalId, bloodline: 'all' }));
    setSelectedPersonId(focalId);
    setDrawerOpen(false);
    setViewMode('tree');
    await reloadData();
    setFitAllRequestId((n) => n + 1);
  }, [reloadData]);

  const handleRequestDemo = useCallback(() => {
    if (people.length > 1) {
      setDemoConfirmOpen(true);
    } else {
      void executeLoadDemo();
    }
  }, [people.length, executeLoadDemo]);

  const handleJumpToTree = useCallback((personId: string) => {
    setSelectedPersonId(personId);
    setViewMode('tree');
    setFocusRequestId((n) => n + 1);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#f4f6f9] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Clean 3-Zone Top Bar */}
      <header className="h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/90 dark:border-slate-800 px-2.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-5 shrink-0 z-30">
        {/* Zone 1: Brand + Editable Tree Title */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 sm:flex-none">
          <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <GitFork className="w-4 h-4" />
          </div>
          <input
            aria-label="Название семейного древа"
            value={treeTitle}
            onChange={(e) => setTreeTitle(e.target.value)}
            onBlur={() =>
              void db.meta.put({
                id: 'main',
                title: treeTitle.trim() || 'Семейное древо',
                focalPersonId: filters.focalPersonId ?? undefined,
                updatedAt: Date.now(),
              })
            }
            className="font-serif text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 bg-transparent hover:bg-slate-100/80 dark:hover:bg-slate-800/80 focus:bg-slate-100 dark:focus:bg-slate-800 focus:outline-none rounded-md px-1.5 py-0.5 -ml-1 w-full min-w-0 sm:w-48 md:w-64 lg:w-72 truncate transition-colors"
            title="Нажмите, чтобы переименовать древо"
          />
        </div>

        {/* Zone 2: Deep Archive Search */}
        <div className="relative flex-1 max-w-md min-w-0 hidden md:block">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
          <input
            ref={searchInputRef}
            aria-label="Поиск по семейному архиву"
            value={searchText}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Поиск по ФИО, событиям, заметкам, расшифровкам..."
            className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-slate-100/90 dark:bg-slate-800/80 border border-transparent focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
          />
          {searchText && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => setSearchText('')}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {searchFocused && searchText.trim().length > 0 && (
            <div className="absolute top-11 left-0 right-0 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                  Ничего не найдено по запросу «{searchText.trim()}»
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {searchResults.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={() => {
                        setSelectedPersonId(p.id);
                        setViewMode('tree');
                        setFocusRequestId((n) => n + 1);
                        setDrawerOpen(true);
                        setSearchText('');
                      }}
                      className="w-full text-left px-3.5 py-2.5 text-sm hover:bg-blue-50/70 dark:hover:bg-slate-800 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {formatFullName(p)}
                        </div>
                        {kinshipMap.get(p.id) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {kinshipMap.get(p.id)}
                          </div>
                        )}
                      </div>
                      <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                        {p.birthDate?.year ? `р. ${p.birthDate.year}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Zone 3: View Switch, Theme, Demo & Export CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Segmented View Switch */}
          <div
            role="group"
            aria-label="Режим просмотра"
            className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700"
          >
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'tree'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <GitFork className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Древо</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Список</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleRequestDemo}
            title="Загрузить демонстрационное древо семьи Соколовых"
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span className="hidden sm:inline">Пример</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
            title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Экспорт и архив</span>
            <span className="sm:hidden">Архив</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative flex-1 flex overflow-hidden min-h-0">
        <main className="relative flex-1 overflow-hidden min-w-0">
          {viewMode === 'tree' ? (
            <>
              <TreeCanvas
                layout={layout}
                allPeople={people}
                allUnions={unions}
                mediaItems={mediaItems}
                kinshipMap={kinshipMap}
                filters={filters}
                selectedPersonId={selectedPersonId}
                focusRequestId={focusRequestId}
                fitAllRequestId={fitAllRequestId}
                onSelectPerson={(id) => setSelectedPersonId(id)}
                onOpenProfile={(id) => {
                  setSelectedPersonId(id);
                  setDrawerOpen(true);
                }}
                onQuickAdd={(personId, relation) => {
                  const target = people.find((p) => p.id === personId);
                  if (target) setAddModal({ person: target, relation });
                }}
                onToggleFilters={() => setFiltersOpen((v) => !v)}
                onLoadDemo={handleRequestDemo}
                filtersOpen={filtersOpen}
              />

              {filtersOpen && (
                <div className="absolute left-3 sm:left-4 top-14 sm:top-4 z-30 max-w-[calc(100vw-24px)]">
                  <FilterPanel
                    filters={filters}
                    counts={filterCounts}
                    onChange={setFilters}
                    onClose={() => setFiltersOpen(false)}
                  />
                </div>
              )}
            </>
          ) : (
            <PeopleDirectory
              people={people}
              mediaItems={mediaItems}
              kinshipMap={kinshipMap}
              selectedPersonId={selectedPersonId}
              onJumpToTree={handleJumpToTree}
              onOpenProfile={(id) => {
                setSelectedPersonId(id);
                setDrawerOpen(true);
              }}
            />
          )}
        </main>

        {/* Profile Drawer: side-by-side on lg+, overlay on smaller screens */}
        {drawerOpen && selectedPerson && (
          <div className="fixed inset-y-0 right-0 z-40 lg:static lg:inset-auto lg:z-20 flex max-w-full">
            <ProfileDrawer
              person={selectedPerson}
              allPeople={people}
              allUnions={unions}
              allEvents={events}
              allMedia={mediaItems}
              kinshipLabel={kinshipMap.get(selectedPerson.id) ?? ''}
              isFocal={filters.focalPersonId === selectedPerson.id}
              onClose={() => setDrawerOpen(false)}
              onChanged={() => void reloadData()}
              onSelectPerson={(id) => {
                setSelectedPersonId(id);
                setFocusRequestId((n) => n + 1);
              }}
              onQuickAdd={(personId, relation) => {
                const target = people.find((p) => p.id === personId);
                if (target) setAddModal({ person: target, relation });
              }}
            />
          </div>
        )}
      </div>

      {/* Add Relative / Marry Existing Modal */}
      {addModal && (
        <AddRelationModal
          targetPerson={addModal.person}
          initialRelation={addModal.relation}
          allPeople={people}
          allUnions={unions}
          onClose={() => setAddModal(null)}
          onSaved={async (newId) => {
            await reloadData();
            if (newId) {
              setSelectedPersonId(newId);
              setFocusRequestId((n) => n + 1);
            }
          }}
        />
      )}

      {/* Export, Print & Dashboard Modal */}
      {exportOpen && (
        <ExportPrintModal
          layout={layout}
          people={people}
          unions={unions}
          events={events}
          mediaItems={mediaItems}
          treeTitle={treeTitle}
          onClose={() => setExportOpen(false)}
          onImported={async () => {
            setDrawerOpen(false);
            await reloadData();
            setFitAllRequestId((n) => n + 1);
          }}
        />
      )}

      {/* Demo Replacement Confirmation */}
      <ConfirmDialog
        open={demoConfirmOpen}
        title="Загрузить пример семьи Соколовых?"
        message="Текущие данные в локальной базе будут заменены демонстрационным древом из 8 персон. Перед заменой вы можете сохранить архив в разделе «Экспорт и архив»."
        confirmLabel="Загрузить пример"
        tone="primary"
        onConfirm={() => void executeLoadDemo()}
        onCancel={() => setDemoConfirmOpen(false)}
      />
    </div>
  );
}
