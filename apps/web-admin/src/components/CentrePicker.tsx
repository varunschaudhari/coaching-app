import { Building2 } from 'lucide-react';
import { setCentre, useCentre, useMyCentres } from '../lib/centre';

/** Header switch between centres; hidden when the person works at one centre only. */
export function CentrePicker() {
  const mine = useMyCentres();
  const { centreId } = useCentre();
  const items = mine.data?.items ?? [];
  if (items.length < 2) return null;
  return (
    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pr-2 pl-3 text-sm shadow-xs">
      <Building2 className="size-4 text-brand-600" aria-hidden />
      <span className="sr-only">Centre</span>
      <select
        value={centreId ?? ''}
        onChange={(e) => setCentre(e.target.value ? Number(e.target.value) : null)}
        className="max-w-44 truncate bg-transparent font-medium text-slate-700 outline-none"
      >
        <option value="">{mine.data?.all ? 'All centres' : 'All my centres'}</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
