import type { DateQualifier, FuzzyDate } from '../../types/family';

interface FuzzyDateInputProps {
  label: string;
  value?: FuzzyDate;
  onChange: (next?: FuzzyDate) => void;
}

const MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

export function FuzzyDateInput({ label, value, onChange }: FuzzyDateInputProps) {
  const qualifier: DateQualifier = value?.qualifier ?? 'exact';
  const day = value?.day ?? '';
  const month = value?.month ?? '';
  const year = value?.year ?? '';

  const update = (patch: Partial<FuzzyDate>) => {
    const next: FuzzyDate = {
      qualifier,
      day: value?.day,
      month: value?.month,
      year: value?.year,
      raw: value?.raw,
      ...patch,
    };
    if (!next.year && !next.month && !next.day && !next.raw) {
      onChange(undefined);
    } else {
      onChange(next);
    }
  };

  const ctrlCls =
    'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500';

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</div>
      <div className="grid grid-cols-12 gap-1.5">
        <select
          aria-label={`${label}: точность`}
          value={qualifier}
          onChange={(e) => update({ qualifier: e.target.value as DateQualifier })}
          className={`col-span-3 font-medium ${ctrlCls}`}
        >
          <option value="exact">Точно</option>
          <option value="about">Около</option>
          <option value="before">До</option>
          <option value="after">После</option>
          <option value="decade">Десятилетие</option>
        </select>

        <input
          type="number"
          min={1}
          max={31}
          aria-label={`${label}: день`}
          placeholder="День"
          disabled={qualifier === 'decade'}
          value={day}
          onChange={(e) => update({ day: e.target.value ? Number(e.target.value) : undefined })}
          className={`col-span-2 font-mono tabular-nums ${ctrlCls}`}
        />

        <select
          aria-label={`${label}: месяц`}
          disabled={qualifier === 'decade'}
          value={month}
          onChange={(e) => update({ month: e.target.value ? Number(e.target.value) : undefined })}
          className={`col-span-4 ${ctrlCls}`}
        >
          <option value="">Месяц</option>
          {MONTHS.map((m, idx) => (
            <option key={m} value={idx + 1}>
              {m}
            </option>
          ))}
        </select>

        <input
          type="number"
          min={1000}
          max={2100}
          aria-label={`${label}: год`}
          placeholder="Год"
          value={year}
          onChange={(e) => update({ year: e.target.value ? Number(e.target.value) : undefined })}
          className={`col-span-3 font-mono tabular-nums ${ctrlCls}`}
        />
      </div>
    </div>
  );
}
