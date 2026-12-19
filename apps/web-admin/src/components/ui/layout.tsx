import { TILE_TONES, type TileTone } from '@coaching/theme';
import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { navEntryFor } from '../../lib/nav';
import { cn } from './cn';

const tileSizes = {
  sm: { box: 'size-8 rounded-lg', icon: 'size-4' },
  md: { box: 'size-10 rounded-xl', icon: 'size-5' },
  lg: { box: 'size-12 rounded-2xl', icon: 'size-6' },
} as const;

/**
 * An icon on a soft colour tile, the look used across the admin and the apps.
 * Colours come from @coaching/theme so the web and the phone apps match.
 */
export function IconTile({
  icon: Icon,
  tone = 'blue',
  size = 'md',
  solid = false,
  className,
}: {
  icon: LucideIcon;
  tone?: TileTone;
  size?: keyof typeof tileSizes;
  /** A filled tile with a white icon, for the selected item or a highlight. */
  solid?: boolean;
  className?: string;
}) {
  const c = TILE_TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-colors',
        tileSizes[size].box,
        className,
      )}
      style={{
        backgroundColor: solid ? c.solid : c.bg,
        color: solid ? '#ffffff' : c.fg,
        boxShadow: solid ? `0 6px 14px -6px ${c.solid}` : undefined,
      }}
      aria-hidden
    >
      <Icon className={tileSizes[size].icon} strokeWidth={2} />
    </span>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
  className,
  padded = true,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section
      className={cn(
        'rounded-2xl border border-slate-200/70 bg-white shadow-card',
        padded && 'p-5 sm:p-6',
        className,
      )}
    >
      {title || actions ? (
        <div
          className={cn(
            'flex flex-wrap items-start justify-between gap-3',
            padded ? 'mb-5' : 'border-b border-slate-100 px-5 py-4 sm:px-6',
          )}
        >
          <div>
            {title ? <h2 className="text-base font-semibold text-slate-900">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  const { pathname } = useLocation();
  const entry = navEntryFor(pathname);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="flex min-w-0 items-center gap-4">
        {entry ? (
          <IconTile
            icon={entry.item.icon}
            tone={entry.tone}
            size="lg"
            className="hidden sm:inline-flex"
          />
        ) : null}
        <div className="min-w-0">
          {eyebrow ? (
            <p className="mb-1 text-xs font-semibold tracking-wider text-brand-600 uppercase">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm text-slate-500">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const statTones = {
  brand: 'blue',
  success: 'green',
  warning: 'amber',
  danger: 'rose',
  info: 'sky',
  violet: 'violet',
} as const satisfies Record<string, TileTone>;

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'brand',
  hint,
  trend,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof statTones;
  hint?: ReactNode;
  /** Percent change; positive is shown green. */
  trend?: number;
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop">
      <div
        className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-60"
        style={{ backgroundColor: TILE_TONES[statTones[tone]].bg }}
        aria-hidden
      />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="tabular mt-2 text-[26px] leading-none font-bold tracking-tight text-slate-900">
            {value}
          </p>
        </div>
        <IconTile icon={Icon} tone={statTones[tone]} solid />
      </div>
      {hint || trend !== undefined ? (
        <div className="relative mt-3 flex items-center gap-2 text-xs text-slate-500">
          {trend !== undefined ? (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 font-medium',
                trend >= 0 ? 'text-emerald-600' : 'text-red-600',
              )}
            >
              {trend >= 0 ? (
                <ArrowUpRight className="size-3.5" />
              ) : (
                <ArrowDownRight className="size-3.5" />
              )}
              {Math.abs(trend)}%
            </span>
          ) : null}
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 rounded-3xl bg-brand-50/60 p-2.5">
        <IconTile icon={Icon} tone="blue" size="lg" />
      </div>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: ReadonlyArray<{ value: T; label: string; count?: number }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn('inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1', className)}
    >
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition',
            tab.value === value
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-500 hover:text-slate-800',
          )}
        >
          {tab.label}
          {tab.count !== undefined ? (
            <span
              className={cn(
                'tabular rounded-full px-1.5 text-xs',
                tab.value === value ? 'bg-brand-50 text-brand-700' : 'bg-slate-200 text-slate-600',
              )}
            >
              {tab.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center gap-3">{children}</div>;
}

export function DescriptionList({
  items,
  cols = 2,
}: {
  items: Array<{ label: string; value: ReactNode }>;
  cols?: 1 | 2 | 3;
}) {
  return (
    <dl
      className={cn(
        'grid gap-x-6 gap-y-4',
        cols === 2 && 'sm:grid-cols-2',
        cols === 3 && 'sm:grid-cols-3',
      )}
    >
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            {item.label}
          </dt>
          <dd className="mt-1 text-sm text-slate-900">{item.value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
