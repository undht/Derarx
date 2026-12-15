import { useState } from 'react';
import { Calendar, Plus, Trash2 } from 'lucide-react';
import { db, createId } from '../../db/database';
import type { EventCategory, FuzzyDate, LifeEvent } from '../../types/family';
import { formatFuzzyDate } from '../../engine/formatters';
import { FuzzyDateInput } from './FuzzyDateInput';

interface EventsTabProps {
  personId: string;
  events: LifeEvent[];
  onChanged: () => void;
}

const EVENT_LABELS: Record<EventCategory, string> = {
  military: 'Военная служба / Призыв',
  education: 'Образование',
  work: 'Работа / Карьера',
  relocation: 'Переезд',
  award: 'Награда / Достижение',
  marriage: 'Семья / Брак',
  story: 'Семейная история',
  birth: 'Рождение',
  death: 'Память / Захоронение',
  other: 'Другое событие',
};

export function EventsTab({ personId, events, onChanged }: EventsTabProps) {
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState<EventCategory>('work');
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [date, setDate] = useState<FuzzyDate | undefined>(undefined);
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');

  const sorted = [...events].sort((a, b) => (a.date?.year ?? 9999) - (b.date?.year ?? 9999));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Введите заголовок события.');
      return;
    }
    setFormError('');
    await db.events.add({
      id: createId('ev'),
      personId,
      category,
      title: title.trim().slice(0, 200),
      date,
      place: place.trim().slice(0, 200),
      description: description.trim().slice(0, 10_000),
      mediaIds: [],
      createdAt: Date.now(),
    });
    setTitle('');
    setPlace('');
    setDate(undefined);
    setDescription('');
    setAdding(false);
    onChanged();
  };

  const handleDelete = async (id: string) => {
    await db.events.delete(id);
    onChanged();
  };

  const inputCls =
    'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 tabular-nums">
          <Calendar className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          События и истории ({events.length})
        </div>
        <button
          type="button"
          onClick={() => {
            setAdding((v) => !v);
            setFormError('');
          }}
          className="px-3 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 flex items-center gap-1 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить событие
        </button>
      </div>

      {adding && (
        <form
          onSubmit={handleAdd}
          noValidate
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3"
        >
          {formError && (
            <div role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Категория
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className={inputCls}
              >
                {Object.entries(EVENT_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Место
              </label>
              <input
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                placeholder="Город / часть / завод"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Заголовок *
            </label>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="Напр.: Призыв в армию / Окончание института"
              className={inputCls}
            />
          </div>

          <FuzzyDateInput label="Дата события" value={date} onChange={setDate} />

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Подробности
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="История, детали, воспоминания..."
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-700 text-white hover:bg-blue-800"
            >
              Сохранить событие
            </button>
          </div>
        </form>
      )}

      {sorted.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          Событий пока нет. Добавьте службу, переезды, учёбу или семейные истории.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-100 dark:border-slate-800">
          {sorted.map((ev) => (
            <div key={ev.id} className="py-3 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                    {[EVENT_LABELS[ev.category], formatFuzzyDate(ev.date), ev.place]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    {ev.title}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(ev.id)}
                  aria-label={`Удалить событие «${ev.title}»`}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {ev.description && (
                <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed pt-0.5">
                  {ev.description}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
