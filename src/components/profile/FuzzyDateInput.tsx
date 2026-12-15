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

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-semibold text-slate-600">{label}</label>
      <div className="grid grid-cols-12 gap-1.5">
        <select
          value={qualifier}
          onChange={(e) => update({ qualifier: e.target.value as DateQualifier })}
          className="col-span-3 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-medium text-slate-700"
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
          placeholder="День"
          disabled={qualifier === 'decade'}
          value={day}
          onChange={(e) => update({ day: e.target.value ? Number(e.target.value) : undefined })}
          className="col-span-2 rounded-xl border border-slate-200 px-2.5 py-2 text-xs disabled:bg-slate-50"
        />

        <select
          disabled={qualifier === 'decade'}
          value={month}
          onChange={(e) => update({ month: e.target.value ? Number(e.target.value) : undefined })}
          className="col-span-4 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs text-slate-700 disabled:bg-slate-50"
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
          placeholder="Год"
          value={year}
          onChange={(e) => update({ year: e.target.value ? Number(e.target.value) : undefined })}
          className="col-span-3 rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
        />
      </div>
    </div>
  );
}
