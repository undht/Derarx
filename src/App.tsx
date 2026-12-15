import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Sparkles,
  Download,
  UserCircle2,
  GitFork,
  FolderOpen,
} from 'lucide-react';
import { db, ensureInitialTree } from './db/database';
import { loadDemoFamily, setFocalPerson, type RelationKind } from './db/actions';
import type { LifeEvent, MediaItem, Person, Union, ViewFilters } from './types/family';
import { computeFilterCounts, getVisiblePersonIds } from './engine/filters';
import { computeTreeLayout } from './engine/layout';
import { formatFullName } from './engine/formatters';
import { buildGraphIndex, getKinshipLabel } from './engine/kinship';
import { TreeCanvas } from './components/canvas/TreeCanvas';
import { FilterPanel } from './components/layout/FilterPanel';
import { AddRelationModal } from './components/modals/AddRelationModal';
import { ProfileDrawer } from './components/profile/ProfileDrawer';
import { ExportPrintModal } from './components/modals/ExportPrintModal';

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
  const [searchText, setSearchText] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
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
    setFilters((prev) => ({
      ...prev,
      focalPersonId:
        prev.focalPersonId && allP.some((p) => p.id === prev.focalPersonId)
          ? prev.focalPersonId
          : meta?.focalPersonId ?? root.id,
    }));
    setSelectedPersonId((prev) =>
      prev && allP.some((p) => p.id === prev) ? prev : root.id
    );
  }, []);

  useEffect(() => {
    reloadData();
  }, [reloadData]);

  const graphIndex = useMemo(() => buildGraphIndex(people, unions), [people, unions]);

  const visibleIds = useMemo(
    () =>
      getVisiblePersonIds(
        people,
        unions,
        filters.focalPersonId,
        filters.bloodline,
        filters.maxGenerations
      ),
    [people, unions, filters]
  );

  const filterCounts = useMemo(
    () => computeFilterCounts(people, unions, filters),
    [people, unions, filters]
  );

  const layout = useMemo(
    () => computeTreeLayout(people, unions, visibleIds, filters.focalPersonId),
    [people, unions, visibleIds, filters.focalPersonId]
  );

  const selectedPerson = useMemo(
    () => people.find((p) => p.id === selectedPersonId) ?? null,
    [people, selectedPersonId]
  );

  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    const mediaTextByPerson = new Map<string, string>();
    for (const m of mediaItems) {
      const txt = `${m.title} ${m.category ?? ''} ${m.transcription ?? ''}`.toLowerCase();
      for (const pid of m.personIds) {
        mediaTextByPerson.set(pid, `${mediaTextByPerson.get(pid) ?? ''} ${txt}`);
      }
    }
    return people
      .filter((p) => {
        const hay = `${formatFullName(p)} ${p.birthLastName} ${p.birthPlace} ${p.note} ${p.biography} ${mediaTextByPerson.get(p.id) ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [people, mediaItems, searchText]);

  const handleLoadDemo = async () => {
    if (people.length > 1 && !window.confirm('Заменить текущее древо примером семьи Соколовых?')) {
      return;
    }
    const focalId = await loadDemoFamily();
    setFilters((prev) => ({ ...prev, focalPersonId: focalId }));
    setSelectedPersonId(focalId);
    setDrawerOpen(false);
    await reloadData();
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-4 shrink-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
            <GitFork className="w-4 h-4" />
          </div>
          <div>
            <input
              value={treeTitle}
              onChange={(e) => setTreeTitle(e.target.value)}
              onBlur={() =>
                db.meta.put({
                  id: 'main',
                  title: treeTitle.trim() || 'Семейное древо',
                  focalPersonId: filters.focalPersonId ?? undefined,
                  updatedAt: Date.now(),
                })
              }
              className="text-sm font-bold text-slate-900 leading-none bg-transparent focus:outline-none focus:bg-slate-100 rounded px-1 -ml-1"
              title="Нажмите, чтобы переименовать древо"
            />
            <div className="text-[11px] text-slate-500 mt-0.5">
              100% локально · {people.length} чел. · {mediaItems.length} файлов
            </div>
          </div>
        </div>

        {/* Deep Archive Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={searchText}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Поиск по ФИО, биографиям, документам и расшифровкам..."
            className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-100 border border-transparent focus:bg-white focus:border-blue-400 text-sm focus:outline-none transition"
          />
          {searchFocused && searchResults.length > 0 && (
            <div className="absolute top-11 left-0 right-0 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-40">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  onMouseDown={() => {
                    setSelectedPersonId(p.id);
                    setDrawerOpen(true);
                    setSearchText('');
                  }}
                  className="w-full text-left px-3.5 py-2 text-sm hover:bg-blue-50 flex items-center justify-between"
                >
                  <span className="font-medium text-slate-800">{formatFullName(p)}</span>
                  <span className="text-xs text-slate-400">
                    {p.birthDate?.year ? `р. ${p.birthDate.year}` : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleLoadDemo}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 flex items-center gap-1.5 transition"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            Пример
          </button>

          {selectedPerson && (
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                drawerOpen
                  ? 'bg-slate-900 text-white'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Анкета и архив
            </button>
          )}

          {selectedPerson && selectedPerson.id !== filters.focalPersonId && (
            <button
              onClick={async () => {
                await setFocalPerson(selectedPerson.id);
                setFilters((prev) => ({ ...prev, focalPersonId: selectedPerson.id }));
                await reloadData();
              }}
              title="Построить древо от выбранной персоны"
              className="p-2 rounded-xl text-blue-700 bg-blue-50 hover:bg-blue-100 transition"
            >
              <UserCircle2 className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={() => setExportOpen(true)}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 shadow-xs transition"
          >
            <Download className="w-3.5 h-3.5" />
            Экспорт и печать
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative flex-1 flex overflow-hidden">
        <main className="relative flex-1 overflow-hidden">
          <TreeCanvas
            layout={layout}
            allPeople={people}
            allUnions={unions}
            mediaItems={mediaItems}
            filters={filters}
            selectedPersonId={selectedPersonId}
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
            filtersOpen={filtersOpen}
          />

          {filtersOpen && (
            <div className="absolute left-4 top-4 z-30">
              <FilterPanel
                filters={filters}
                counts={filterCounts}
                onChange={setFilters}
                onClose={() => setFiltersOpen(false)}
              />
            </div>
          )}
        </main>

        {drawerOpen && selectedPerson && (
          <ProfileDrawer
            person={selectedPerson}
            allPeople={people}
            allUnions={unions}
            allEvents={events}
            allMedia={mediaItems}
            kinshipLabel={getKinshipLabel(graphIndex, filters.focalPersonId, selectedPerson.id)}
            isFocal={filters.focalPersonId === selectedPerson.id}
            onClose={() => setDrawerOpen(false)}
            onChanged={reloadData}
            onSelectPerson={(id) => setSelectedPersonId(id)}
            onQuickAdd={(personId, relation) => {
              const target = people.find((p) => p.id === personId);
              if (target) setAddModal({ person: target, relation });
            }}
          />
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
            if (newId) setSelectedPersonId(newId);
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
          }}
        />
      )}
    </div>
  );
}
