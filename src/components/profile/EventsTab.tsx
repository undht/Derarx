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
  story: 'Семейная история / Воспоминание',
  birth: 'Рождение',
  death: 'Память / Захоронение',
  other: 'Другое событие',
};

export function EventsTab({ personId, events, onChanged }: EventsTabProps) {
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState<EventCategory>('military');
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [date, setDate] = useState<FuzzyDate | undefined>(undefined);
  const [description, setDescription] = useState('');

  const sorted = [...events].sort((a, b) => (a.date?.year ?? 9999) - (b.date?.year ?? 9999));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await db.events.add({
      id: createId('ev'),
      personId,
      category,
      title: title.trim(),
      date,
      place: place.trim(),
      description: description.trim(),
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-blue-600" />
          События и истории ({events.length})
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Добавить событие
        </button>
      </div>

      {adding && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-3"
        >
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Категория</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium"
              >
                {Object.entries(EVENT_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Место</label>
              <input
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                placeholder="Город / часть / завод"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Заголовок *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Напр.: Призыв в армию / Окончание института"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
          </div>

          <FuzzyDateInput label="Дата события" value={date} onChange={setDate} />

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Подробности</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="История, детали, воспоминания..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-white"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
            >
              Сохранить событие
            </button>
          </div>
        </form>
      )}

      {sorted.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
          Событий пока нет. Добавьте службу в армии, переезды, учёбу или семейные истории.
        </div>
      ) : (
        <div className="space-y-2.5">
          {sorted.map((ev) => (
            <div
              key={ev.id}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-1"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">
                    {EVENT_LABELS[ev.category]}
                  </span>
                  <div className="text-sm font-bold text-slate-900 mt-1">{ev.title}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(ev.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-xs text-slate-500">
                {[formatFuzzyDate(ev.date), ev.place].filter(Boolean).join(' · ')}
              </div>
              {ev.description && (
                <p className="text-xs text-slate-700 whitespace-pre-wrap pt-1">{ev.description}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
