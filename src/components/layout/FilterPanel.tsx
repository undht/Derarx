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
    <div className="w-80 bg-white rounded-2xl shadow-xl border border-slate-200/90 p-5 space-y-5 select-none">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">Количество поколений</h3>
          <p className="text-xs text-slate-500 mt-0.5">от главной персоны</p>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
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
          value={filters.maxGenerations}
          onChange={(e) => onChange({ ...filters, maxGenerations: Number(e.target.value) })}
          className="w-full accent-blue-600 cursor-pointer"
        />
        <div className="flex justify-between text-xs font-medium text-slate-500 mt-1 px-0.5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <span key={n} className={filters.maxGenerations === n ? 'text-blue-600 font-bold' : ''}>
              {n}
            </span>
          ))}
          <span className={filters.maxGenerations >= 7 ? 'text-blue-600 font-bold' : ''}>7+</span>
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-4">
        {BLOODLINE_OPTIONS.map((opt) => {
          const active = filters.bloodline === opt.key;
          return (
            <button
              key={opt.key}
              onClick={() => onChange({ ...filters, bloodline: opt.key })}
              className={`w-full text-left px-3.5 py-2.5 rounded-xl flex items-center justify-between transition ${
                active
                  ? 'bg-blue-50 border border-blue-200 text-blue-950'
                  : 'hover:bg-slate-50 border border-transparent text-slate-800'
              }`}
            >
              <div>
                <div className="text-sm font-semibold leading-snug">{opt.title}</div>
                {opt.subtitle && <div className="text-xs text-slate-500">{opt.subtitle}</div>}
              </div>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                  active ? 'bg-white text-blue-700 shadow-xs' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {counts[opt.key]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-slate-100 pt-4 space-y-2.5 text-sm">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 font-medium">Показывать фото</span>
          <input
            type="checkbox"
            checked={filters.showPhotos}
            onChange={(e) => onChange({ ...filters, showPhotos: e.target.checked })}
            className="w-4 h-4 accent-blue-600 rounded"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 font-medium">Годы жизни</span>
          <input
            type="checkbox"
            checked={filters.showDates}
            onChange={(e) => onChange({ ...filters, showDates: e.target.checked })}
            className="w-4 h-4 accent-blue-600 rounded"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-slate-700 font-medium">Значки архива (аудио/док.)</span>
          <input
            type="checkbox"
            checked={filters.showMediaBadges}
            onChange={(e) => onChange({ ...filters, showMediaBadges: e.target.checked })}
            className="w-4 h-4 accent-blue-600 rounded"
          />
        </label>
      </div>
    </div>
  );
}
