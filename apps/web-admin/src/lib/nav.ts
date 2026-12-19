import type { MessageKey } from '@coaching/i18n';
import type { TileTone } from '@coaching/theme';
import type { Permission } from '@coaching/types';
import {
  Award,
  Wallet,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  ListChecks,
  Video,
  Target,
  Wand2,
  FolderOpen,
  MessageCircleQuestion,
  Megaphone,
  ClipboardList,
  Library,
  CalendarDays,
  IndianRupee,
  RotateCcw,
  GraduationCap,
  Inbox,
  UserPlus,
  UsersRound,
  Layers,
  LayoutDashboard,
  ScrollText,
  Settings,
  Users,
  Trophy,
  CalendarHeart,
  Building2,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Shown only to roles with this permission. */
  permission?: Permission;
  end?: boolean;
}

export interface NavGroup {
  label?: MessageKey;
  /** The colour of this area's icon tiles, so pages are easy to find by colour too. */
  tone: TileTone;
  items: NavItem[];
}

/** The sidebar. Each feature module adds its pages here. */
export const NAV: NavGroup[] = [
  { tone: 'blue', items: [{ to: '/', label: 'nav.dashboard', icon: LayoutDashboard, end: true }] },
  {
    label: 'nav.frontDesk',
    tone: 'sky',
    items: [
      { to: '/enquiries', label: 'nav.enquiries', icon: Inbox, permission: 'enquiries.manage' },
      {
        to: '/scholarships',
        label: 'nav.scholarships',
        icon: Award,
        permission: 'enquiries.manage',
      },
      {
        to: '/admissions/new',
        label: 'nav.admissions',
        icon: UserPlus,
        // Admitting makes the student and parent logins.
        permission: 'users.manage',
      },
      { to: '/students', label: 'nav.students', icon: UsersRound, permission: 'users.read' },
    ],
  },
  {
    label: 'nav.finance',
    tone: 'green',
    items: [
      { to: '/fees', label: 'nav.fees', icon: IndianRupee, permission: 'fees.collect' },
      { to: '/refunds', label: 'nav.refunds', icon: RotateCcw, permission: 'fees.collect' },
      { to: '/payroll', label: 'nav.payroll', icon: Wallet, permission: 'payroll.manage' },
    ],
  },
  {
    label: 'nav.academics',
    tone: 'violet',
    items: [
      { to: '/batches', label: 'nav.batches', icon: Layers, permission: 'timetable.read' },
      {
        to: '/timetable',
        label: 'nav.timetable',
        icon: CalendarDays,
        permission: 'timetable.read',
      },
      {
        to: '/attendance',
        label: 'nav.attendance',
        icon: CalendarCheck,
        permission: 'attendance.mark',
      },
      { to: '/live', label: 'nav.liveClasses', icon: Video, permission: 'attendance.mark' },
      { to: '/tests', label: 'nav.tests', icon: ClipboardList, permission: 'tests.manage' },
      { to: '/questions', label: 'nav.questions', icon: Library, permission: 'tests.manage' },
      { to: '/papers', label: 'nav.papers', icon: Wand2, permission: 'tests.manage' },
      {
        to: '/homework',
        label: 'nav.homework',
        icon: BookOpenCheck,
        permission: 'homework.manage',
      },
      {
        to: '/library',
        label: 'nav.materials',
        icon: FolderOpen,
        permission: 'materials.manage',
      },
      {
        to: '/doubts',
        label: 'nav.doubts',
        icon: MessageCircleQuestion,
        permission: 'doubts.answer',
      },
      { to: '/syllabus', label: 'nav.syllabus', icon: ListChecks, permission: 'timetable.read' },
      { to: '/leaderboard', label: 'nav.leaderboard', icon: Trophy, permission: 'users.read' },
      { to: '/meetings', label: 'nav.meetings', icon: CalendarHeart, permission: 'ptm.manage' },
      { to: '/academics', label: 'nav.courses', icon: GraduationCap, permission: 'batches.manage' },
    ],
  },
  {
    label: 'nav.communication',
    tone: 'orange',
    items: [{ to: '/notices', label: 'nav.notices', icon: Megaphone, permission: 'notices.send' }],
  },
  {
    label: 'nav.insights',
    tone: 'teal',
    items: [
      { to: '/reports', label: 'nav.reports', icon: BarChart3, permission: 'reports.view' },
      { to: '/centres', label: 'nav.centres', icon: Building2, permission: 'reports.view' },
      { to: '/chapters', label: 'nav.chapters', icon: Target, permission: 'tests.manage' },
    ],
  },
  {
    label: 'nav.admin',
    tone: 'slate',
    items: [
      { to: '/users', label: 'nav.users', icon: Users, permission: 'users.read' },
      { to: '/settings', label: 'nav.settings', icon: Settings, permission: 'settings.manage' },
      { to: '/audit', label: 'nav.audit', icon: ScrollText, permission: 'audit.read' },
    ],
  },
];

/** The sidebar entry for a path (the longest match), with its area's colour. */
export function navEntryFor(pathname: string): { item: NavItem; tone: TileTone } | null {
  let best: { item: NavItem; tone: TileTone } | null = null;
  for (const group of NAV) {
    for (const item of group.items) {
      const match =
        item.to === '/'
          ? pathname === '/'
          : pathname === item.to || pathname.startsWith(`${item.to}/`);
      if (match && (!best || item.to.length > best.item.to.length))
        best = { item, tone: group.tone };
    }
  }
  return best;
}
