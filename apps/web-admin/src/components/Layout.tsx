import { LOCALE_LABELS, LOCALES, type Locale } from '@coaching/i18n';
import { ROLE_LABELS } from '@coaching/types';
import { CornerDownLeft, Globe, LogOut, Menu, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useBranding } from '../lib/branding';
import { useI18n } from '../lib/i18n';
import { NAV, type NavItem } from '../lib/nav';
import { useSession, useSignOut } from '../lib/session';
import { Avatar, IconTile, cn } from './ui';
import { CentrePicker } from './CentrePicker';
import { InstallButton } from './Pwa';

export function BrandMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { branding } = useBranding();
  const dim = size === 'lg' ? 'size-11 text-lg' : 'size-9 text-sm';
  if (branding.logoUrl) {
    return <img src={branding.logoUrl} alt="" className={cn('rounded-xl object-contain', dim)} />;
  }
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 font-bold text-white shadow-md shadow-brand-600/30',
        dim,
      )}
    >
      {branding.shortName}
    </span>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useSession();
  const { t } = useI18n();
  const { branding, institute } = useBranding();
  const permissions = data?.permissions ?? [];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <BrandMark />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold text-slate-900">{branding.appName}</p>
          <p className="truncate text-xs text-slate-500">{institute.name}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pt-1 pb-6">
        {NAV.map((group, i) => {
          const items = group.items.filter(
            (item) => !item.permission || permissions.includes(item.permission),
          );
          if (items.length === 0) return null;
          return (
            <div key={i}>
              {group.label ? (
                <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  {t(group.label)}
                </p>
              ) : null}
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm transition',
                          isActive
                            ? 'bg-brand-50 font-semibold text-brand-800'
                            : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive ? (
                            <span
                              className="absolute top-2 bottom-2 -left-3 w-1 rounded-r-full bg-brand-600"
                              aria-hidden
                            />
                          ) : null}
                          <IconTile
                            icon={item.icon}
                            tone={isActive ? 'blue' : group.tone}
                            solid={isActive}
                            size="sm"
                          />
                          {t(item.label)}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </div>
  );
}

/** Type a page name to jump to it, like the search box in most modern school apps. */
function PageSearch() {
  const { data } = useSession();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const permissions = data?.permissions;
  const pages = useMemo(
    () =>
      NAV.flatMap((g) =>
        g.items
          .filter((i) => !i.permission || permissions?.includes(i.permission))
          .map((item) => ({ item, tone: g.tone })),
      ),
    [permissions],
  );
  const q = query.trim().toLowerCase();
  const matches = q
    ? pages.filter((p) => t(p.item.label).toLowerCase().includes(q)).slice(0, 7)
    : [];
  const go = (item: NavItem) => {
    setQuery('');
    setOpen(false);
    navigate(item.to);
  };

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches[0]) go(matches[0].item);
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder={t('search.pages')}
        aria-label={t('search.pages')}
        className="h-10 w-full rounded-xl border border-transparent bg-slate-100/80 pr-3 pl-10 text-sm text-slate-900 transition placeholder:text-slate-400 hover:bg-slate-100 focus:border-brand-300 focus:bg-white focus:ring-4 focus:ring-brand-500/10 focus:outline-none"
      />
      {open && matches.length ? (
        <ul className="absolute inset-x-0 top-12 z-40 animate-pop-in rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop">
          {matches.map(({ item, tone }, i) => (
            <li key={item.to}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(item)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <IconTile icon={item.icon} tone={tone} size="sm" />
                {t(item.label)}
                {i === 0 ? <CornerDownLeft className="ml-auto size-3.5 text-slate-400" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function UserMenu() {
  const { data } = useSession();
  const { t, locale, setLocale } = useI18n();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!data) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-3 rounded-xl py-1 pr-2 pl-1 transition hover:bg-slate-100"
      >
        <Avatar name={data.user.name} />
        <span className="hidden text-left sm:block">
          <span className="block text-sm font-medium text-slate-900">{data.user.name}</span>
          <span className="block text-xs text-slate-500">{ROLE_LABELS[data.user.role]}</span>
        </span>
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-60 animate-pop-in rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop">
            <div className="px-3 py-2">
              <p className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Globe className="size-3.5" /> {t('mobile.language')}
              </p>
              <div className="mt-2 flex gap-1">
                {LOCALES.map((l: Locale) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLocale(l)}
                    className={cn(
                      'flex-1 rounded-md px-2 py-1 text-xs font-medium',
                      l === locale
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    )}
                  >
                    {LOCALE_LABELS[l]}
                  </button>
                ))}
              </div>
            </div>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
              onClick={async () => {
                setOpen(false);
                await signOut();
                navigate('/login', { replace: true });
              }}
            >
              <LogOut className="size-4" /> {t('action.signOut')}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function Layout() {
  // The mobile menu closes itself when a link is tapped (Sidebar's onNavigate).
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200/70 bg-white lg:block">
        <Sidebar />
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-fade-in bg-white">
            <button
              type="button"
              className="absolute top-5 right-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}
      <div className="lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <div className="hidden flex-1 sm:block">
            <PageSearch />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <InstallButton compact />
            <CentrePicker />
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
