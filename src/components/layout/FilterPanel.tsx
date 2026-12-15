import type { BloodlineFilter, ViewFilters } from '../../types/family';
import type { FilterCounts } from '../../engine/filters';
import { X } from 'lucide-react';

interface FilterPanelProps {
  filters: ViewFilters;
  counts: FilterCounts;
  onChange: (next: ViewFilters) => void;
  onClose: () => void;
}

const BLOODLINE_OPTIONS: Array<{
  key: BloodlineFilter;
  title: string;
  subtitle?: string;
}> = [
  { key: 'all', title: 'Все персоны' },
  { key: 'blood_with_partners', title: 'Только кровные', subtitle: 'со своими партнёрами' },
  { key: 'blood_only', title: 'Только кровные', subtitle: 'без партнёров' },
  {
    key: 'direct_with_partners',
    title: 'Прямые предки и потомки',
    subtitle: 'со своими партнёрами',
  },
];

export function FilterPanel({ filters, counts, onChange, onClose }: FilterPanelProps) {
  return (
    <div
      role="region"
      aria-label="Фильтры отображения древа"
      className="w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5 select-none"
    >
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Глубина поколений
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">от главной персоны</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть фильтры"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title="Закрыть фильтры"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <input
          type="range"
          min={1}
          max={7}
          step={1}
          aria-label="Количество поколений"
          value={filters.maxGenerations}
          onChange={(e) => onChange({ ...filters, maxGenerations: Number(e.target.value) })}
          className="w-full accent-blue-700 cursor-pointer"
        />
        <div className="flex justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 px-0.5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <span
              key={n}
              className={
                filters.maxGenerations === n ? 'text-blue-700 dark:text-blue-400 font-bold' : ''
              }
            >
              {n}
            </span>
          ))}
          <span
            className={
              filters.maxGenerations >= 7 ? 'text-blue-700 dark:text-blue-400 font-bold' : ''
            }
          >
            7+
          </span>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-4">
        {BLOODLINE_OPTIONS.map((opt) => {
          const active = filters.bloodline === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => onChange({ ...filters, bloodline: opt.key })}
              className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors ${
                active
                  ? 'bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-950 dark:text-blue-100'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-transparent text-slate-800 dark:text-slate-200'
              }`}
            >
              <div>
                <div className="text-xs font-semibold leading-snug">{opt.title}</div>
                {opt.subtitle && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {opt.subtitle}
                  </div>
                )}
              </div>
              <span
                className={`text-xs font-mono tabular-nums font-semibold ${
                  active
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {counts[opt.key]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5 text-xs">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 dark:text-slate-300 font-medium">Показывать портреты</span>
          <input
            type="checkbox"
            checked={filters.showPhotos}
            onChange={(e) => onChange({ ...filters, showPhotos: e.target.checked })}
            className="w-4 h-4 accent-blue-700 rounded"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 dark:text-slate-300 font-medium">Годы жизни</span>
          <input
            type="checkbox"
            checked={filters.showDates}
            onChange={(e) => onChange({ ...filters, showDates: e.target.checked })}
            className="w-4 h-4 accent-blue-700 rounded"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 dark:text-slate-300 font-medium">
            Счётчики архива (фото / голос / док.)
          </span>
          <input
            type="checkbox"
            checked={filters.showMediaBadges}
            onChange={(e) => onChange({ ...filters, showMediaBadges: e.target.checked })}
            className="w-4 h-4 accent-blue-700 rounded"
          />
        </label>
      </div>
    </div>
  );
}
