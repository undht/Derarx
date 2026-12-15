import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Minus,
  Crosshair,
  Maximize2,
  Camera,
  Mic,
  FileText,
  UserPlus,
  Heart,
  Baby,
  Users,
  SlidersHorizontal,
} from 'lucide-react';
import type { MediaItem, Person, Union, ViewFilters } from '../../types/family';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  type LayoutResult,
} from '../../engine/layout';
import {
  formatLifespan,
  getInitials,
} from '../../engine/formatters';
import { buildGraphIndex, getKinshipLabel } from '../../engine/kinship';
import type { RelationKind } from '../../db/actions';

interface TreeCanvasProps {
  layout: LayoutResult;
  allPeople: Person[];
  allUnions: Union[];
  mediaItems: MediaItem[];
  filters: ViewFilters;
  selectedPersonId: string | null;
  onSelectPerson: (personId: string) => void;
  onOpenProfile: (personId: string) => void;
  onQuickAdd: (personId: string, relation: RelationKind) => void;
  onToggleFilters: () => void;
  filtersOpen: boolean;
}

const MIN_SCALE = 0.22;
const MAX_SCALE = 2.4;

export function TreeCanvas({
  layout,
  allPeople,
  allUnions,
  mediaItems,
  filters,
  selectedPersonId,
  onSelectPerson,
  onOpenProfile,
  onQuickAdd,
  onToggleFilters,
  filtersOpen,
}: TreeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ mouseX: 0, mouseY: 0, tx: 0, ty: 0 });
  const hasAutoCentered = useRef(false);

  // Build avatar ObjectURL map & media badge counters per person
  const [avatarUrls, setAvatarUrls] = useState(() => new Map<string, string>());

  useEffect(() => {
    const urls = new Map<string, string>();
    const mediaById = new Map(mediaItems.map((m) => [m.id, m]));
    for (const p of allPeople) {
      if (p.avatarMediaId) {
        const m = mediaById.get(p.avatarMediaId);
        if (m) urls.set(p.id, URL.createObjectURL(m.blob));
      }
    }
    setAvatarUrls(urls);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [allPeople, mediaItems]);

  const mediaBadgesByPerson = useMemo(() => {
    const map = new Map<string, { photos: number; audio: number; docs: number }>();
    for (const m of mediaItems) {
      for (const pid of m.personIds) {
        if (!map.has(pid)) map.set(pid, { photos: 0, audio: 0, docs: 0 });
        const b = map.get(pid)!;
        if (m.kind === 'photo') b.photos++;
        else if (m.kind === 'audio') b.audio++;
        else b.docs++;
      }
    }
    return map;
  }, [mediaItems]);

  const graphIndex = useMemo(() => buildGraphIndex(allPeople, allUnions), [allPeople, allUnions]);

  const centerOnCard = useCallback(
    (personId: string | null, targetScale?: number) => {
      const el = containerRef.current;
      if (!el || layout.cards.length === 0) return;
      const card =
        (personId ? layout.cardMap.get(personId) : undefined) ?? layout.cards[0];
      const rect = el.getBoundingClientRect();
      const s = targetScale ?? transform.scale;
      const cx = card.x + card.width / 2;
      const cy = card.y + card.height / 2;
      setTransform({
        x: rect.width / 2 - cx * s,
        y: rect.height / 2 - cy * s,
        scale: s,
      });
    },
    [layout, transform.scale]
  );

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || layout.cards.length === 0) return;
    const rect = el.getBoundingClientRect();
    const scaleX = (rect.width - 80) / layout.bounds.width;
    const scaleY = (rect.height - 120) / layout.bounds.height;
    const s = Math.max(MIN_SCALE, Math.min(1.05, Math.min(scaleX, scaleY)));
    const cx = layout.bounds.minX + layout.bounds.width / 2;
    const cy = layout.bounds.minY + layout.bounds.height / 2;
    setTransform({
      x: rect.width / 2 - cx * s,
      y: rect.height / 2 - cy * s,
      scale: s,
    });
  }, [layout]);

  useEffect(() => {
    if (!hasAutoCentered.current && layout.cards.length > 0) {
      hasAutoCentered.current = true;
      fitToScreen();
    }
  }, [layout.cards.length, fitToScreen]);

  // Cursor-anchored mouse wheel zoom (non-passive listener so page never scrolls)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      setTransform((prev) => {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor));
        const worldX = (mouseX - prev.x) / prev.scale;
        const worldY = (mouseY - prev.y) / prev.scale;
        return {
          scale: nextScale,
          x: mouseX - worldX * nextScale,
          y: mouseY - worldY * nextScale,
        };
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    // Ignore drags starting on buttons/cards
    if ((e.target as HTMLElement).closest('[data-card-interactive="true"]')) return;
    setIsPanning(true);
    panStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      tx: transform.x,
      ty: transform.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.mouseX;
    const dy = e.clientY - panStartRef.current.mouseY;
    setTransform((prev) => ({
      ...prev,
      x: panStartRef.current.tx + dx,
      y: panStartRef.current.ty + dy,
    }));
  };

  const stopPanning = () => setIsPanning(false);

  const zoomBy = (factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setTransform((prev) => {
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor));
      const worldX = (cx - prev.x) / prev.scale;
      const worldY = (cy - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: cx - worldX * nextScale,
        y: cy - worldY * nextScale,
      };
    });
  };

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={stopPanning}
      onMouseLeave={stopPanning}
      className={`relative w-full h-full overflow-hidden select-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{
        backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
        backgroundSize: `${24 * transform.scale}px ${24 * transform.scale}px`,
        backgroundPosition: `${transform.x}px ${transform.y}px`,
        backgroundColor: '#eef3f8',
      }}
    >
      {/* Transformed Infinite World Layer */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
        }}
      >
        {/* SVG Edges Layer */}
        <svg
          className="overflow-visible pointer-events-none absolute top-0 left-0"
          width="1"
          height="1"
        >
          {layout.unions.map((u, unionIdx) => {
            const partnerCards = u.partnerIds
              .map((id) => layout.cardMap.get(id))
              .filter((c): c is NonNullable<typeof c> => Boolean(c));
            const childCards = u.childIds
              .map((id) => layout.cardMap.get(id))
              .filter((c): c is NonNullable<typeof c> => Boolean(c));

            const isDashed = u.type === 'civil' || u.type === 'divorced';
            const unionStroke =
              u.type === 'divorced'
                ? '#f43f5e'
                : u.isLongDistance
                  ? '#8b5cf6'
                  : '#3b82f6';

            return (
              <g key={u.union.id}>
                {/* Partner -> Union connectors */}
                {partnerCards.map((pc) => {
                  const px =
                    !u.isLongDistance && partnerCards.length === 2
                      ? pc.x + CARD_WIDTH / 2 < u.x
                        ? pc.x + CARD_WIDTH
                        : pc.x
                      : pc.x + CARD_WIDTH / 2;
                  const py =
                    !u.isLongDistance && partnerCards.length === 2
                      ? pc.y + CARD_HEIGHT / 2
                      : pc.y + CARD_HEIGHT;

                  if (!u.isLongDistance && partnerCards.length === 2) {
                    return (
                      <line
                        key={`${u.union.id}_p_${pc.person.id}`}
                        x1={px}
                        y1={py}
                        x2={u.x}
                        y2={u.y}
                        stroke={unionStroke}
                        strokeWidth={2.2}
                        strokeDasharray={isDashed ? '6 4' : undefined}
                      />
                    );
                  }

                  // Smooth cubic curve for 3+ spouses or cross-tree marriages
                  const ctrlY = Math.max(py, u.y) + (u.isLongDistance ? 24 : 8);
                  return (
                    <path
                      key={`${u.union.id}_p_${pc.person.id}`}
                      d={`M ${px} ${py} C ${px} ${ctrlY}, ${u.x} ${ctrlY}, ${u.x} ${u.y}`}
                      fill="none"
                      stroke={unionStroke}
                      strokeWidth={2.2}
                      strokeDasharray={isDashed ? '6 4' : undefined}
                    />
                  );
                })}

                {/* Union -> Child orthogonal bus connectors */}
                {childCards.length > 0 &&
                  (() => {
                    const minChildY = Math.min(...childCards.map((c) => c.y));
                    const stagger = (unionIdx % 4) * 11;
                    const busY = Math.max(u.y + 16, minChildY - 24 - stagger);
                    return (
                      <>
                        <line
                          x1={u.x}
                          y1={u.y}
                          x2={u.x}
                          y2={busY}
                          stroke="#94a3b8"
                          strokeWidth={2}
                        />
                        {childCards.map((cc) => {
                          const cx = cc.x + CARD_WIDTH / 2;
                          const cy = cc.y;
                          return (
                            <path
                              key={`${u.union.id}_c_${cc.person.id}`}
                              d={`M ${u.x} ${busY} L ${cx} ${busY} L ${cx} ${cy}`}
                              fill="none"
                              stroke="#94a3b8"
                              strokeWidth={2}
                              strokeLinejoin="round"
                            />
                          );
                        })}
                      </>
                    );
                  })()}

                {/* Union Node Dot */}
                {partnerCards.length >= 2 && (
                  <circle
                    cx={u.x}
                    cy={u.y}
                    r={5.5}
                    fill="#ffffff"
                    stroke={unionStroke}
                    strokeWidth={2.4}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Person Cards Layer */}
        {layout.cards.map((card) => {
          const p = card.person;
          const isSelected = selectedPersonId === p.id;
          const isFocal = filters.focalPersonId === p.id;
          const avatarUrl = avatarUrls.get(p.id);
          const badges = mediaBadgesByPerson.get(p.id);
          const kinship = getKinshipLabel(graphIndex, filters.focalPersonId, p.id);
          const lifespan = formatLifespan(p);

          const accentRing =
            p.gender === 'M'
              ? 'border-blue-400 bg-blue-50 text-blue-700'
              : p.gender === 'F'
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-slate-300 bg-slate-100 text-slate-600';

          return (
            <div
              key={p.id}
              data-card-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                onSelectPerson(p.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenProfile(p.id);
              }}
              style={{
                left: card.x,
                top: card.y,
                width: card.width,
                height: card.height,
              }}
              className={`absolute rounded-2xl bg-white p-2.5 flex items-center gap-3 cursor-pointer transition-shadow ${
                isSelected
                  ? 'ring-2 ring-blue-600 shadow-lg border border-blue-200 z-20'
                  : isFocal
                    ? 'ring-2 ring-amber-400/90 shadow-md border border-amber-200 z-10'
                    : 'shadow-sm hover:shadow-md border border-slate-200/90'
              } ${!p.isLiving ? 'bg-slate-50/95' : ''}`}
            >
              {/* Avatar */}
              {filters.showPhotos && (
                <div
                  className={`w-14 h-14 rounded-xl border-2 shrink-0 overflow-hidden flex items-center justify-center font-bold text-base ${accentRing}`}
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={p.firstName}
                      className={`w-full h-full object-cover ${!p.isLiving ? 'grayscale-[35%]' : ''}`}
                    />
                  ) : (
                    <span>{getInitials(p)}</span>
                  )}
                </div>
              )}

              {/* Text Details */}
              <div className="min-w-0 flex-1 flex flex-col justify-center">
                {kinship && (
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-600 truncate">
                    {kinship}
                  </div>
                )}
                <div className="text-[13px] font-bold text-slate-900 leading-tight truncate">
                  {p.lastName || '—'}
                </div>
                <div className="text-[12px] font-medium text-slate-700 leading-tight truncate">
                  {[p.firstName, p.patronymic].filter(Boolean).join(' ')}
                </div>
                <div className="flex items-center justify-between mt-1 gap-1">
                  {filters.showDates && (
                    <span className="text-[11px] text-slate-500 truncate">{lifespan}</span>
                  )}
                  {filters.showMediaBadges && badges && (
                    <div className="flex items-center gap-1 text-slate-400 shrink-0">
                      {badges.photos > 0 && <Camera className="w-3 h-3 text-sky-500" />}
                      {badges.audio > 0 && <Mic className="w-3 h-3 text-violet-500" />}
                      {badges.docs > 0 && <FileText className="w-3 h-3 text-amber-500" />}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Relation Action Bar on Selected Card */}
              {isSelected && (
                <div
                  data-card-interactive="true"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute -bottom-11 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-slate-900 text-white px-2 py-1 rounded-xl shadow-lg whitespace-nowrap z-30"
                >
                  <button
                    onClick={() => onQuickAdd(p.id, 'parent')}
                    className="px-2 py-1 rounded-lg hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1"
                    title="Добавить родителя"
                  >
                    <UserPlus className="w-3 h-3" /> Родитель
                  </button>
                  <button
                    onClick={() => onQuickAdd(p.id, 'spouse')}
                    className="px-2 py-1 rounded-lg hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1"
                    title="Добавить супруга(у) или связать с существующим"
                  >
                    <Heart className="w-3 h-3 text-rose-400" /> Брак
                  </button>
                  <button
                    onClick={() => onQuickAdd(p.id, 'child')}
                    className="px-2 py-1 rounded-lg hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1"
                    title="Добавить ребёнка"
                  >
                    <Baby className="w-3 h-3 text-sky-400" /> Ребёнок
                  </button>
                  <button
                    onClick={() => onQuickAdd(p.id, 'sibling')}
                    className="px-2 py-1 rounded-lg hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1"
                    title="Добавить брата/сестру"
                  >
                    <Users className="w-3 h-3 text-emerald-400" /> Брат/Сестра
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom-Right Floating Controls (matches reference UI) */}
      <div className="absolute right-4 bottom-4 flex flex-col gap-2 z-20">
        <button
          onClick={onToggleFilters}
          title="Фильтры поколений и родства"
          className={`w-10 h-10 rounded-xl shadow-md border flex items-center justify-center transition ${
            filtersOpen
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
        <div className="bg-white rounded-xl shadow-md border border-slate-200 flex flex-col overflow-hidden">
          <button
            onClick={() => centerOnCard(filters.focalPersonId, 1)}
            title="Центрировать на главной персоне"
            className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50 border-b border-slate-100"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            onClick={fitToScreen}
            title="Вместить всё древо"
            className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
        <div className="bg-white rounded-xl shadow-md border border-slate-200 flex flex-col overflow-hidden">
          <button
            onClick={() => zoomBy(1.2)}
            title="Приблизить"
            className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50 border-b border-slate-100"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            onClick={() => zoomBy(1 / 1.2)}
            title="Отдалить"
            className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Zoom indicator pill */}
      <div className="absolute left-4 bottom-4 bg-white/90 backdrop-blur-xs border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-600 shadow-xs pointer-events-none">
        Масштаб: {Math.round(transform.scale * 100)}% · Колесо мыши — зум · Двойной клик — анкета
      </div>
    </div>
  );
}
