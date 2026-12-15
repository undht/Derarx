import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Map as MapIcon,
  FolderOpen,
} from 'lucide-react';
import type { MediaItem, Person, Union, ViewFilters } from '../../types/family';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  type LayoutCard,
  type LayoutResult,
} from '../../engine/layout';
import { formatLifespan, getInitials } from '../../engine/formatters';
import { getCachedThumbUrl, loadThumbUrl } from '../../db/mediaCache';
import type { RelationKind } from '../../db/actions';

interface TreeCanvasProps {
  layout: LayoutResult;
  allPeople: Person[];
  allUnions: Union[];
  mediaItems: MediaItem[];
  kinshipMap: Map<string, string>;
  filters: ViewFilters;
  selectedPersonId: string | null;
  focusRequestId: number;
  fitAllRequestId: number;
  onSelectPerson: (personId: string) => void;
  onOpenProfile: (personId: string) => void;
  onQuickAdd: (personId: string, relation: RelationKind) => void;
  onToggleFilters: () => void;
  onLoadDemo: () => void;
  filtersOpen: boolean;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 2.4;
const CULL_THRESHOLD = 40;
const CULL_MARGIN = 320;

interface Camera {
  x: number;
  y: number;
  scale: number;
}

interface MediaCounts {
  photos: number;
  audio: number;
  docs: number;
}

/** Lazily loads tiny 144px thumbnail from LRU cache only when card is mounted & photos enabled */
function useAvatarThumb(avatarMediaId: string | undefined, enabled: boolean): string | null {
  const [url, setUrl] = useState<string | null>(() =>
    enabled && avatarMediaId ? getCachedThumbUrl(avatarMediaId) ?? null : null
  );

  useEffect(() => {
    if (!enabled || !avatarMediaId) {
      setUrl(null);
      return;
    }
    const cached = getCachedThumbUrl(avatarMediaId);
    if (cached) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    loadThumbUrl(avatarMediaId).then((loaded) => {
      if (!cancelled) setUrl(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarMediaId, enabled]);

  return url;
}

interface PersonCardItemProps {
  card: LayoutCard;
  isSelected: boolean;
  isFocal: boolean;
  isRelated: boolean;
  dimmed: boolean;
  kinship: string;
  badges?: MediaCounts;
  showPhotos: boolean;
  showDates: boolean;
  showMediaBadges: boolean;
  onSelectPerson: (id: string) => void;
  onOpenProfile: (id: string) => void;
  onQuickAdd: (id: string, rel: RelationKind) => void;
}

const PersonCardItem = memo(function PersonCardItem({
  card,
  isSelected,
  isFocal,
  isRelated,
  dimmed,
  kinship,
  badges,
  showPhotos,
  showDates,
  showMediaBadges,
  onSelectPerson,
  onOpenProfile,
  onQuickAdd,
}: PersonCardItemProps) {
  const p = card.person;
  const avatarUrl = useAvatarThumb(p.avatarMediaId, showPhotos);
  const lifespan = formatLifespan(p);
  const givenLine = [p.firstName, p.patronymic].filter(Boolean).join(' ');

  const monogramClasses =
    p.gender === 'M'
      ? 'border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200'
      : p.gender === 'F'
        ? 'border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200'
        : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';

  const cardSurface = isSelected
    ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-500 ring-2 ring-blue-600/20 dark:ring-blue-500/30 shadow-lg z-20'
    : isFocal
      ? 'bg-white dark:bg-slate-900 border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-400/20 shadow-md z-10'
      : isRelated
        ? 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-700/80 shadow-sm z-10'
        : p.isLiving
          ? 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs hover:shadow-md'
          : 'bg-slate-50/95 dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs';

  return (
    <div
      data-card-interactive="true"
      data-person-id={p.id}
      role="button"
      tabIndex={0}
      aria-label={`${p.lastName || ''} ${givenLine}${kinship ? `, ${kinship}` : ''}`.trim()}
      aria-pressed={isSelected}
      onClick={(e) => {
        e.stopPropagation();
        onSelectPerson(p.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpenProfile(p.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectPerson(p.id);
        }
      }}
      style={{
        transform: `translate3d(${card.x}px, ${card.y}px, 0)`,
        width: card.width,
        height: card.height,
      }}
      className={`absolute top-0 left-0 rounded-xl border p-2.5 flex items-center gap-3 transition-[border-color,box-shadow,opacity] duration-150 ${cardSurface} ${
        dimmed ? 'opacity-60' : 'opacity-100'
      }`}
    >
      {showPhotos && (
        <div
          className={`w-13 h-13 rounded-lg border shrink-0 overflow-hidden flex items-center justify-center font-semibold text-sm tracking-tight ${monogramClasses}`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={p.firstName}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover ${!p.isLiving ? 'grayscale-[40%]' : ''}`}
            />
          ) : (
            <span>{getInitials(p)}</span>
          )}
        </div>
      )}

      <div className="min-w-0 flex-1 flex flex-col justify-center">
        {kinship && (
          <div
            className={`text-[11px] font-medium truncate leading-tight mb-0.5 ${
              isFocal
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-blue-700 dark:text-blue-400'
            }`}
          >
            {kinship}
          </div>
        )}
        <div className="text-[13.5px] font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
          {p.lastName || '—'}
        </div>
        <div className="text-[12px] font-medium text-slate-600 dark:text-slate-300 leading-tight truncate mt-0.5">
          {givenLine || 'Без имени'}
        </div>
        {(showDates || (showMediaBadges && badges)) && (
          <div className="flex items-center justify-between mt-1.5 gap-1.5">
            {showDates && (
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                {lifespan}
              </span>
            )}
            {showMediaBadges && badges && (
              <div className="flex items-center gap-1.5 text-slate-400 dark:text-slate-500 shrink-0">
                {badges.photos > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-sky-600 dark:text-sky-400">
                    <Camera className="w-3 h-3" />
                    {badges.photos}
                  </span>
                )}
                {badges.audio > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-violet-600 dark:text-violet-400">
                    <Mic className="w-3 h-3" />
                    {badges.audio}
                  </span>
                )}
                {badges.docs > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                    <FileText className="w-3 h-3" />
                    {badges.docs}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Contextual Action Bar below selected card */}
      {isSelected && (
        <div
          data-card-interactive="true"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="absolute -bottom-11 left-1/2 -translate-x-1/2 flex items-center gap-0.5 bg-slate-900 dark:bg-slate-800 border border-slate-800 dark:border-slate-700 text-white px-1.5 py-1 rounded-xl shadow-xl whitespace-nowrap z-30"
        >
          <button
            type="button"
            onClick={() => onQuickAdd(p.id, 'parent')}
            className="px-2 py-1 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 transition-colors"
            title="Добавить родителя"
          >
            <UserPlus className="w-3 h-3 text-slate-300" />
            Родитель
          </button>
          <button
            type="button"
            onClick={() => onQuickAdd(p.id, 'spouse')}
            className="px-2 py-1 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 transition-colors"
            title="Добавить супруга(у) или связать с существующим"
          >
            <Heart className="w-3 h-3 text-rose-400" />
            Брак
          </button>
          <button
            type="button"
            onClick={() => onQuickAdd(p.id, 'child')}
            className="px-2 py-1 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 transition-colors"
            title="Добавить ребёнка"
          >
            <Baby className="w-3 h-3 text-sky-400" />
            Ребёнок
          </button>
          <button
            type="button"
            onClick={() => onQuickAdd(p.id, 'sibling')}
            className="px-2 py-1 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-medium flex items-center gap-1 transition-colors"
            title="Добавить брата или сестру"
          >
            <Users className="w-3 h-3 text-emerald-400" />
            Сиблинг
          </button>
          <span className="w-px h-4 bg-slate-700 mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onOpenProfile(p.id)}
            className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-[11px] font-semibold flex items-center gap-1 transition-colors"
            title="Открыть анкету и архив"
          >
            <FolderOpen className="w-3 h-3" />
            Анкета
          </button>
        </div>
      )}
    </div>
  );
});

export function TreeCanvas({
  layout,
  mediaItems,
  kinshipMap,
  filters,
  selectedPersonId,
  focusRequestId,
  fitAllRequestId,
  onSelectPerson,
  onOpenProfile,
  onQuickAdd,
  onToggleFilters,
  onLoadDemo,
  filtersOpen,
}: TreeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const minimapRectRef = useRef<SVGRectElement>(null);

  const cameraRef = useRef<Camera>({ x: 0, y: 0, scale: 1 });
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const hasAutoCentered = useRef(false);

  const [isPanning, setIsPanning] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [viewportTick, setViewportTick] = useState(0);

  // Pointer tracking for smooth mouse pan + multi-touch pinch-to-zoom
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>());
  const panOriginRef = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const pinchStartRef = useRef<{ dist: number; scale: number; midX: number; midY: number } | null>(null);

  const applyCameraToDom = useCallback(() => {
    const cam = cameraRef.current;
    const world = worldRef.current;
    const container = containerRef.current;
    if (world) {
      world.style.transform = `translate3d(${cam.x}px, ${cam.y}px, 0) scale(${cam.scale})`;
    }
    if (container) {
      const gridStep = Math.max(12, 24 * cam.scale);
      container.style.backgroundSize = `${gridStep}px ${gridStep}px`;
      container.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    }
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(cam.scale * 100)}%`;
    }
    if (minimapRectRef.current && container) {
      const rect = container.getBoundingClientRect();
      const vx = -cam.x / cam.scale;
      const vy = -cam.y / cam.scale;
      const vw = rect.width / cam.scale;
      const vh = rect.height / cam.scale;
      minimapRectRef.current.setAttribute('x', String(vx));
      minimapRectRef.current.setAttribute('y', String(vy));
      minimapRectRef.current.setAttribute('width', String(vw));
      minimapRectRef.current.setAttribute('height', String(vh));
    }
  }, []);

  const scheduleCameraPaint = useCallback(
    (needsCullUpdate = false) => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          applyCameraToDom();
        });
      }
      if (needsCullUpdate && layout.cards.length > CULL_THRESHOLD) {
        if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(() => {
          setViewportTick((t) => t + 1);
        }, 120);
      }
    },
    [applyCameraToDom, layout.cards.length]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  const centerOnCard = useCallback(
    (personId: string | null, targetScale?: number) => {
      const el = containerRef.current;
      if (!el || layout.cards.length === 0) return;
      const card =
        (personId ? layout.cardMap.get(personId) : undefined) ?? layout.cards[0];
      const rect = el.getBoundingClientRect();
      const s = targetScale ?? cameraRef.current.scale;
      const cx = card.x + card.width / 2;
      const cy = card.y + card.height / 2;
      cameraRef.current = {
        x: rect.width / 2 - cx * s,
        y: rect.height / 2 - cy * s,
        scale: s,
      };
      applyCameraToDom();
      if (layout.cards.length > CULL_THRESHOLD) setViewportTick((t) => t + 1);
    },
    [layout, applyCameraToDom]
  );

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || layout.cards.length === 0) return;
    const rect = el.getBoundingClientRect();
    const scaleX = (rect.width - 96) / layout.bounds.width;
    const scaleY = (rect.height - 140) / layout.bounds.height;
    const s = Math.max(MIN_SCALE, Math.min(1.02, Math.min(scaleX, scaleY)));
    const cx = layout.bounds.minX + layout.bounds.width / 2;
    const cy = layout.bounds.minY + layout.bounds.height / 2;
    cameraRef.current = {
      x: rect.width / 2 - cx * s,
      y: rect.height / 2 - cy * s,
      scale: s,
    };
    applyCameraToDom();
    if (layout.cards.length > CULL_THRESHOLD) setViewportTick((t) => t + 1);
  }, [layout, applyCameraToDom]);

  const zoomBy = useCallback(
    (factor: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const prev = cameraRef.current;
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor));
      const worldX = (cx - prev.x) / prev.scale;
      const worldY = (cy - prev.y) / prev.scale;
      cameraRef.current = {
        scale: nextScale,
        x: cx - worldX * nextScale,
        y: cy - worldY * nextScale,
      };
      scheduleCameraPaint(true);
    },
    [scheduleCameraPaint]
  );

  // Initial auto-fit once layout populates
  useEffect(() => {
    if (!hasAutoCentered.current && layout.cards.length > 0) {
      hasAutoCentered.current = true;
      fitToScreen();
    } else if (layout.cards.length > 0) {
      applyCameraToDom();
    }
  }, [layout.cards.length, fitToScreen, applyCameraToDom]);

  // Explicit center request (e.g. from directory jump or demo load)
  useEffect(() => {
    if (focusRequestId > 0) {
      if (selectedPersonId && layout.cardMap.has(selectedPersonId)) {
        centerOnCard(selectedPersonId, Math.max(cameraRef.current.scale, 0.9));
      } else {
        fitToScreen();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequestId]);

  // Explicit fit-all request (e.g. demo load or archive import)
  useEffect(() => {
    if (fitAllRequestId > 0 && layout.cards.length > 0) {
      fitToScreen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitAllRequestId]);

  // Re-sync minimap rect & keep tree visible across large viewport resizes
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let prevW = el.clientWidth;
    let prevH = el.clientHeight;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = rect.width;
      const h = rect.height;
      if (Math.abs(w - prevW) > 120 || Math.abs(h - prevH) > 120) {
        prevW = w;
        prevH = h;
        fitToScreen();
      } else {
        applyCameraToDom();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyCameraToDom, fitToScreen]);

  // Cursor-anchored mouse wheel zoom (zero React re-renders!)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const prev = cameraRef.current;
      const delta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.pow(1.0014, -delta);
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor));
      const worldX = (mouseX - prev.x) / prev.scale;
      const worldY = (mouseY - prev.y) / prev.scale;

      cameraRef.current = {
        scale: nextScale,
        x: mouseX - worldX * nextScale,
        y: mouseY - worldY * nextScale,
      };
      scheduleCameraPaint(true);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [scheduleCameraPaint]);

  // Keyboard navigation shortcuts (+, -, 0, f) when not typing in an input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomBy(1.2);
      } else if (e.key === '-') {
        e.preventDefault();
        zoomBy(1 / 1.2);
      } else if (e.key === '0') {
        e.preventDefault();
        fitToScreen();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        centerOnCard(filters.focalPersonId, 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomBy, fitToScreen, centerOnCard, filters.focalPersonId]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-card-interactive="true"]')) return;
    if ((e.target as HTMLElement).closest('[data-canvas-ui="true"]')) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      setIsPanning(true);
      panOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        tx: cameraRef.current.x,
        ty: cameraRef.current.y,
      };
      pinchStartRef.current = null;
    } else if (activePointersRef.current.size === 2) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const rect = containerRef.current?.getBoundingClientRect();
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        scale: cameraRef.current.scale,
        midX: (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0),
        midY: (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0),
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const prev = cameraRef.current;
      const nextScale = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, pinchStartRef.current.scale * (dist / pinchStartRef.current.dist))
      );
      const mx = pinchStartRef.current.midX;
      const my = pinchStartRef.current.midY;
      const worldX = (mx - prev.x) / prev.scale;
      const worldY = (my - prev.y) / prev.scale;
      cameraRef.current = {
        scale: nextScale,
        x: mx - worldX * nextScale,
        y: my - worldY * nextScale,
      };
      scheduleCameraPaint(true);
      return;
    }

    if (activePointersRef.current.size === 1) {
      const dx = e.clientX - panOriginRef.current.x;
      const dy = e.clientY - panOriginRef.current.y;
      cameraRef.current = {
        ...cameraRef.current,
        x: panOriginRef.current.tx + dx,
        y: panOriginRef.current.ty + dy,
      };
      scheduleCameraPaint(true);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) pinchStartRef.current = null;
    if (activePointersRef.current.size === 0) {
      setIsPanning(false);
    } else if (activePointersRef.current.size === 1) {
      const remaining = [...activePointersRef.current.values()][0];
      panOriginRef.current = {
        x: remaining.x,
        y: remaining.y,
        tx: cameraRef.current.x,
        ty: cameraRef.current.y,
      };
    }
  };

  const mediaBadgesByPerson = useMemo(() => {
    const map = new Map<string, MediaCounts>();
    for (const m of mediaItems) {
      for (const pid of m.personIds) {
        let b = map.get(pid);
        if (!b) {
          b = { photos: 0, audio: 0, docs: 0 };
          map.set(pid, b);
        }
        if (m.kind === 'photo') b.photos++;
        else if (m.kind === 'audio') b.audio++;
        else b.docs++;
      }
    }
    return map;
  }, [mediaItems]);

  // Direct lineage highlight set for selected person (parents, spouses, children)
  const relatedToSelected = useMemo(() => {
    const set = new Set<string>();
    if (!selectedPersonId) return set;
    set.add(selectedPersonId);
    for (const u of layout.unions) {
      if (u.partnerIds.includes(selectedPersonId)) {
        u.partnerIds.forEach((id) => set.add(id));
        u.childIds.forEach((id) => set.add(id));
      }
      if (u.childIds.includes(selectedPersonId)) {
        u.partnerIds.forEach((id) => set.add(id));
      }
    }
    return set;
  }, [layout.unions, selectedPersonId]);

  // Viewport culling when tree has many cards
  const visibleCards = useMemo(() => {
    if (layout.cards.length <= CULL_THRESHOLD) return layout.cards;
    const el = containerRef.current;
    if (!el) return layout.cards;
    const rect = el.getBoundingClientRect();
    const cam = cameraRef.current;
    const left = (-cam.x - CULL_MARGIN) / cam.scale;
    const top = (-cam.y - CULL_MARGIN) / cam.scale;
    const right = (rect.width - cam.x + CULL_MARGIN) / cam.scale;
    const bottom = (rect.height - cam.y + CULL_MARGIN) / cam.scale;

    return layout.cards.filter(
      (c) =>
        c.person.id === selectedPersonId ||
        (c.x + c.width >= left && c.x <= right && c.y + c.height >= top && c.y <= bottom)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.cards, selectedPersonId, viewportTick]);

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const el = containerRef.current;
    if (!el || rect.width === 0 || rect.height === 0) return;

    const { minX, minY, width, height } = layout.bounds;
    const worldX = minX + ((e.clientX - rect.left) / rect.width) * width;
    const worldY = minY + ((e.clientY - rect.top) / rect.height) * height;
    const vp = el.getBoundingClientRect();
    const s = cameraRef.current.scale;
    cameraRef.current = {
      scale: s,
      x: vp.width / 2 - worldX * s,
      y: vp.height / 2 - worldY * s,
    };
    scheduleCameraPaint(true);
  };

  return (
    <div
      ref={containerRef}
      data-testid="tree-canvas"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative w-full h-full overflow-hidden select-none touch-none bg-[#f4f6f9] dark:bg-[#0b1120] ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{
        backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.34) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
    >
      {/* Transformed Infinite World Layer (GPU-composited via translate3d) */}
      <div
        ref={worldRef}
        className="absolute top-0 left-0 origin-top-left will-change-transform"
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

            const touchesSelected =
              Boolean(selectedPersonId) &&
              (u.partnerIds.includes(selectedPersonId!) || u.childIds.includes(selectedPersonId!));

            const isDashed = u.type === 'civil' || u.type === 'divorced';
            const unionStroke =
              u.type === 'divorced'
                ? '#e11d48'
                : u.isLongDistance
                  ? '#7c3aed'
                  : touchesSelected
                    ? '#1d4ed8'
                    : '#3b82f6';
            const childStroke = touchesSelected ? '#2563eb' : '#94a3b8';
            const strokeOpacity = selectedPersonId && !touchesSelected ? 0.45 : 0.92;

            return (
              <g key={u.union.id} opacity={strokeOpacity}>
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
                        strokeWidth={touchesSelected ? 2.6 : 2}
                        strokeDasharray={isDashed ? '6 4' : undefined}
                      />
                    );
                  }

                  const ctrlY = Math.max(py, u.y) + (u.isLongDistance ? 24 : 8);
                  return (
                    <path
                      key={`${u.union.id}_p_${pc.person.id}`}
                      d={`M ${px} ${py} C ${px} ${ctrlY}, ${u.x} ${ctrlY}, ${u.x} ${u.y}`}
                      fill="none"
                      stroke={unionStroke}
                      strokeWidth={touchesSelected ? 2.6 : 2}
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
                          stroke={childStroke}
                          strokeWidth={touchesSelected ? 2.2 : 1.8}
                        />
                        {childCards.map((cc) => {
                          const cx = cc.x + CARD_WIDTH / 2;
                          const cy = cc.y;
                          return (
                            <path
                              key={`${u.union.id}_c_${cc.person.id}`}
                              d={`M ${u.x} ${busY} L ${cx} ${busY} L ${cx} ${cy}`}
                              fill="none"
                              stroke={childStroke}
                              strokeWidth={touchesSelected ? 2.2 : 1.8}
                              strokeLinejoin="round"
                            />
                          );
                        })}
                      </>
                    );
                  })()}

                {/* Union Junction Node */}
                {partnerCards.length >= 2 && (
                  <circle
                    cx={u.x}
                    cy={u.y}
                    r={5}
                    className="fill-white dark:fill-slate-900"
                    stroke={unionStroke}
                    strokeWidth={2.2}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Person Cards Layer (Virtualized & Memoized) */}
        {visibleCards.map((card) => {
          const id = card.person.id;
          const isSelected = selectedPersonId === id;
          const isRelated = relatedToSelected.has(id);
          return (
            <PersonCardItem
              key={id}
              card={card}
              isSelected={isSelected}
              isFocal={filters.focalPersonId === id}
              isRelated={isRelated}
              dimmed={Boolean(selectedPersonId) && !isRelated && layout.cards.length > 1}
              kinship={kinshipMap.get(id) ?? ''}
              badges={mediaBadgesByPerson.get(id)}
              showPhotos={filters.showPhotos}
              showDates={filters.showDates}
              showMediaBadges={filters.showMediaBadges}
              onSelectPerson={onSelectPerson}
              onOpenProfile={onOpenProfile}
              onQuickAdd={onQuickAdd}
            />
          );
        })}
      </div>

      {/* Onboarding hint for a fresh 1-person tree */}
      {layout.cards.length === 1 && (
        <div
          data-canvas-ui="true"
          className="absolute top-4 left-1/2 -translate-x-1/2 z-20 max-w-lg w-[calc(100%-2rem)] bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Нажмите на карточку, чтобы добавить родителей, супруга или детей — или откройте готовый
            пример семьи.
          </p>
          <button
            type="button"
            onClick={onLoadDemo}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Загрузить пример
          </button>
        </div>
      )}

      {/* Bottom-Left Minimap + Zoom Status */}
      <div
        data-canvas-ui="true"
        className="absolute left-4 bottom-4 z-20 flex flex-col items-start gap-2"
      >
        {showMinimap && layout.cards.length > 1 && (
          <div className="hidden sm:block bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-800 rounded-xl p-2 shadow-sm">
            <svg
              width={168}
              height={102}
              viewBox={`${layout.bounds.minX} ${layout.bounds.minY} ${layout.bounds.width} ${layout.bounds.height}`}
              onClick={handleMinimapClick}
              className="cursor-pointer block"
              aria-label="Мини-карта семейного древа"
            >
              {layout.cards.map((c) => (
                <rect
                  key={c.person.id}
                  x={c.x}
                  y={c.y}
                  width={c.width}
                  height={c.height}
                  rx={16}
                  className={
                    c.person.id === selectedPersonId
                      ? 'fill-blue-600 dark:fill-blue-400'
                      : c.person.id === filters.focalPersonId
                        ? 'fill-amber-500'
                        : 'fill-slate-300 dark:fill-slate-600'
                  }
                />
              ))}
              <rect
                ref={minimapRectRef}
                x={layout.bounds.minX}
                y={layout.bounds.minY}
                width={layout.bounds.width}
                height={layout.bounds.height}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563eb"
                strokeWidth={Math.max(12, layout.bounds.width * 0.008)}
                rx={12}
              />
            </svg>
          </div>
        )}

        <div className="bg-white/92 dark:bg-slate-900/92 backdrop-blur-xs border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 shadow-xs flex items-center gap-2">
          <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-100">
            <span ref={zoomLabelRef}>100%</span>
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <span className="hidden md:inline">Колесо — зум · Двойной клик — анкета</span>
          <span className="md:hidden">Двойной клик — анкета</span>
          {layout.cards.length > 1 && (
            <button
              type="button"
              onClick={() => setShowMinimap((v) => !v)}
              aria-label={showMinimap ? 'Скрыть мини-карту' : 'Показать мини-карту'}
              title={showMinimap ? 'Скрыть мини-карту' : 'Показать мини-карту'}
              className="hidden sm:inline-flex p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              <MapIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Right Floating Controls */}
      <div
        data-canvas-ui="true"
        className="absolute right-4 bottom-4 flex flex-col gap-2 z-20"
      >
        <button
          type="button"
          onClick={onToggleFilters}
          aria-label="Фильтры поколений и родства"
          aria-expanded={filtersOpen}
          title="Фильтры поколений и родства"
          className={`w-10 h-10 rounded-xl shadow-sm border flex items-center justify-center transition-colors ${
            filtersOpen
              ? 'bg-blue-700 text-white border-blue-700'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          <button
            type="button"
            onClick={() => centerOnCard(filters.focalPersonId, 1)}
            aria-label="Центрировать на главной персоне"
            title="Центрировать на главной персоне (F)"
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors"
          >
            <Crosshair className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={fitToScreen}
            aria-label="Вместить всё древо"
            title="Вместить всё древо (0)"
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          <button
            type="button"
            onClick={() => zoomBy(1.22)}
            aria-label="Приблизить"
            title="Приблизить (+)"
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.22)}
            aria-label="Отдалить"
            title="Отдалить (-)"
            className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
