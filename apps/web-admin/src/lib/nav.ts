import type { MessageKey } from '@coaching/i18n';
import type { Permission } from '@coaching/types';
import {
  CalendarCheck,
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
  Send,
  Settings,
  Users,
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
  items: NavItem[];
}

/** The sidebar. Each feature module adds its pages here. */
export const NAV: NavGroup[] = [
  { items: [{ to: '/', label: 'nav.dashboard', icon: LayoutDashboard, end: true }] },
  {
    label: 'nav.frontDesk',
    items: [
      { to: '/enquiries', label: 'nav.enquiries', icon: Inbox, permission: 'enquiries.manage' },
      {
        to: '/admissions/new',
        label: 'nav.admissions',
        icon: UserPlus,
        permission: 'admissions.manage',
      },
      { to: '/students', label: 'nav.students', icon: UsersRound, permission: 'users.read' },
    ],
  },
  {
    label: 'nav.finance',
    items: [
      { to: '/fees', label: 'nav.fees', icon: IndianRupee, permission: 'fees.collect' },
      { to: '/refunds', label: 'nav.refunds', icon: RotateCcw, permission: 'fees.collect' },
    ],
  },
  {
    label: 'nav.academics',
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
      { to: '/tests', label: 'nav.tests', icon: ClipboardList, permission: 'tests.manage' },
      { to: '/questions', label: 'nav.questions', icon: Library, permission: 'tests.manage' },
      { to: '/academics', label: 'nav.courses', icon: GraduationCap, permission: 'batches.manage' },
    ],
  },
  {
    label: 'nav.communication',
    items: [{ to: '/messages', label: 'nav.notices', icon: Send, permission: 'notices.send' }],
  },
  {
    label: 'nav.admin',
    items: [
      { to: '/users', label: 'nav.users', icon: Users, permission: 'users.read' },
      { to: '/settings', label: 'nav.settings', icon: Settings, permission: 'settings.manage' },
      { to: '/audit', label: 'nav.audit', icon: ScrollText, permission: 'audit.read' },
    ],
  },
];
