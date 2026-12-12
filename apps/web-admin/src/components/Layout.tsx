import { LOCALE_LABELS, LOCALES, type Locale } from '@coaching/i18n';
import { ROLE_LABELS } from '@coaching/types';
import { Globe, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useBranding } from '../lib/branding';
import { useI18n } from '../lib/i18n';
import { NAV } from '../lib/nav';
import { useSession, useSignOut } from '../lib/session';
import { Avatar, cn } from './ui';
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
        'inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 font-bold text-white shadow-md shadow-brand-600/30',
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
          <p className="truncate text-sm font-semibold text-white">{branding.appName}</p>
          <p className="truncate text-xs text-slate-400">{institute.name}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        {NAV.map((group, i) => {
          const items = group.items.filter(
            (item) => !item.permission || permissions.includes(item.permission),
          );
          if (items.length === 0) return null;
          return (
            <div key={i}>
              {group.label ? (
                <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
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
                          'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                          isActive
                            ? 'bg-white/10 text-white shadow-inner shadow-white/5'
                            : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <item.icon
                            className={cn(
                              'size-[18px]',
                              isActive
                                ? 'text-brand-300'
                                : 'text-slate-500 group-hover:text-slate-300',
                            )}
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
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 bg-slate-950 lg:block">
        <Sidebar />
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-fade-in bg-slate-950">
            <button
              type="button"
              className="absolute top-5 right-3 rounded-lg p-1.5 text-slate-400 hover:bg-white/10"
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
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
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
