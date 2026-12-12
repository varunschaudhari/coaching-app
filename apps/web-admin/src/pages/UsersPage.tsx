import {
  canManageRole,
  formatIndianMobile,
  isStaffRole,
  ROLE_LABELS,
  STAFF_ROLES,
  type CreateUserBody,
  type PublicUser,
  type Role,
  type StaffCentres,
  type UpdateUserBody,
} from '@coaching/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  KeyRound,
  LogOut,
  Pencil,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { NewLoginsDialog, type LoginToHandOver } from '../components/NewLogins';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  SearchInput,
  Select,
  Tabs,
  Toolbar,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { timeAgo } from '../lib/format';
import { useCan, useCanAdmit, useSession } from '../lib/session';
import { useLookups, useSave } from '../lib/hooks';

const ROLE_TONE: Record<Role, Tone> = {
  super_admin: 'danger',
  owner: 'brand',
  front_desk: 'info',
  teacher: 'success',
  student: 'neutral',
  parent: 'warning',
};

type Filter = 'all' | 'staff' | Role;

type Pending =
  | { kind: 'reset'; user: PublicUser }
  | { kind: 'deactivate'; user: PublicUser }
  | { kind: 'signOut'; user: PublicUser };

const usersKey = ['users'] as const;

export function UsersPage() {
  const session = useSession();
  const me = session.data?.user;
  const canManage = useCan('users.manage');
  const canStaff = useCan('staff.manage');
  const canAdmit = useCanAdmit();
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: usersKey, queryFn: () => api.users.list() });
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PublicUser | null>(null);
  const [placing, setPlacing] = useState<PublicUser | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [handOver, setHandOver] = useState<{ title: string; logins: LoginToHandOver[] } | null>(
    null,
  );

  const all = users.data?.users;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all?.filter((u) => {
      if (filter === 'staff' && !isStaffRole(u.role)) return false;
      if (filter !== 'all' && filter !== 'staff' && u.role !== filter) return false;
      if (!needle) return true;
      return u.name.toLowerCase().includes(needle) || u.phone.includes(needle.replace(/\D/g, ''));
    });
  }, [all, filter, q]);

  const count = (f: Filter) =>
    all?.filter((u) => (f === 'all' ? true : f === 'staff' ? isStaffRole(u.role) : u.role === f))
      .length;

  /** Whether the signed-in admin may change this account at all. */
  const mayManage = (u: PublicUser) =>
    canManage && !!me && (!isStaffRole(u.role) || canStaff) && canManageRole(me.role, u.role);

  const refresh = () => queryClient.invalidateQueries({ queryKey: usersKey });

  const act = useMutation({
    mutationFn: async (p: Pending) => {
      if (p.kind === 'reset') return { p, reset: await api.users.resetPassword(p.user.id) };
      if (p.kind === 'deactivate') {
        await api.users.update(p.user.id, { isActive: false });
        return { p };
      }
      await api.users.signOut(p.user.id);
      return { p };
    },
    onSuccess: ({ p, reset }) => {
      setPending(null);
      void refresh();
      if (reset) {
        setHandOver({
          title: `New one-time password for ${reset.user.name}`,
          logins: [{ ...reset.user, oneTimePassword: reset.oneTimePassword }],
        });
      } else if (p.kind === 'deactivate') {
        toast.success(`${p.user.name} can no longer sign in`);
      } else {
        toast.success(`${p.user.name} is signed out on every phone and browser`);
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const reactivate = useMutation({
    mutationFn: (u: PublicUser) => api.users.update(u.id, { isActive: true }),
    onSuccess: (u) => {
      toast.success(`${u.name} can sign in again`);
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<PublicUser>[] = [
    {
      key: 'name',
      header: 'Name',
      sort: (u) => u.name.toLowerCase(),
      cell: (u) => (
        <div className="flex items-center gap-3">
          <Avatar name={u.name} size="sm" />
          <div className="min-w-0">
            <p className="font-medium text-slate-900">
              {u.name}
              {u.id === me?.id ? (
                <span className="ml-1.5 text-xs text-slate-400">(you)</span>
              ) : null}
            </p>
            {u.mustChangePassword ? (
              <p className="text-xs text-amber-600">Has not picked a password yet</p>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Mobile',
      cell: (u) => <span className="tabular">{formatIndianMobile(u.phone)}</span>,
    },
    {
      key: 'role',
      header: 'Role',
      sort: (u) => u.role,
      cell: (u) => <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Badge>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (u) =>
        u.isActive ? (
          <Badge tone="success" dot>
            Active
          </Badge>
        ) : (
          <Badge dot>Inactive</Badge>
        ),
    },
    {
      key: 'lastLogin',
      header: 'Last sign-in',
      sort: (u) => u.lastLoginAt ?? '',
      cell: (u) => (
        <span className="text-sm text-slate-500">
          {u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (u) => {
        const self = u.id === me?.id;
        return (
          <div className="flex items-center justify-end gap-0.5">
            {canStaff && (u.role === 'front_desk' || u.role === 'teacher') ? (
              <IconButton icon={Building2} label="Centres" onClick={() => setPlacing(u)} />
            ) : null}
            {mayManage(u) ? (
              <>
                <IconButton icon={Pencil} label="Edit" onClick={() => setEditing(u)} />
                {!self && u.isActive ? (
                  <IconButton
                    icon={KeyRound}
                    label="Reset password"
                    onClick={() => setPending({ kind: 'reset', user: u })}
                  />
                ) : null}
                <IconButton
                  icon={LogOut}
                  label="Sign out everywhere"
                  onClick={() => setPending({ kind: 'signOut', user: u })}
                />
                {!self && u.isActive ? (
                  <IconButton
                    icon={UserX}
                    label="Deactivate"
                    className="hover:bg-red-50 hover:text-red-600"
                    onClick={() => setPending({ kind: 'deactivate', user: u })}
                  />
                ) : null}
                {!u.isActive ? (
                  <IconButton
                    icon={UserCheck}
                    label="Reactivate"
                    className="hover:bg-emerald-50 hover:text-emerald-600"
                    disabled={reactivate.isPending}
                    onClick={() => reactivate.mutate(u)}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        );
      },
    },
  ];

  const confirmCopy: Record<Pending['kind'], { title: string; label: string; body: string }> = {
    reset: {
      title: 'Reset this password?',
      label: 'Reset password',
      body: 'The app makes a new one-time password and shows it to you once. Their old password stops working and they are signed out everywhere.',
    },
    deactivate: {
      title: 'Deactivate this account?',
      label: 'Deactivate',
      body: 'They are signed out at once and cannot sign in until you reactivate the account. Their records stay.',
    },
    signOut: {
      title: 'Sign out everywhere?',
      label: 'Sign out',
      body: 'Ends their sessions on every phone and browser. Their password does not change.',
    },
  };

  return (
    <div>
      <PageHeader
        title="Users & staff"
        description="Everyone who can sign in. Nobody signs up on their own: staff are added here, students and parents with the admission form."
        actions={
          <>
            {canAdmit ? (
              <ButtonLink to="/admissions/new" variant="secondary" icon={UserPlus}>
                Admit a student
              </ButtonLink>
            ) : null}
            {canManage && canStaff ? (
              <Button icon={UserPlus} onClick={() => setAdding(true)}>
                Add staff
              </Button>
            ) : null}
          </>
        }
      />
      {!canManage ? (
        <div className="mb-4">
          <Alert tone="info">
            Only the super admin adds accounts and resets passwords. Ask them if someone cannot sign
            in.
          </Alert>
        </div>
      ) : null}
      <Toolbar>
        <Tabs
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'all', label: 'All', count: count('all') },
            { value: 'staff', label: 'Staff', count: count('staff') },
            { value: 'student', label: 'Students', count: count('student') },
            { value: 'parent', label: 'Parents', count: count('parent') },
          ]}
        />
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder="Search name or mobile"
          className="ml-auto w-full sm:w-72"
        />
      </Toolbar>
      <Alert>{users.error ? errorMessage(users.error) : null}</Alert>
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(u) => u.id}
          loading={users.isPending}
          initialSort={{ key: 'name', dir: 'asc' }}
          empty={
            <EmptyState
              icon={Users}
              title="No users match"
              description="Try another search or filter."
            />
          }
        />
      </Card>
      {adding ? (
        <AddStaffDrawer
          onClose={() => setAdding(false)}
          onCreated={(user, oneTimePassword) => {
            setAdding(false);
            void refresh();
            setHandOver({
              title: `${user.name} is added`,
              logins: [{ ...user, oneTimePassword }],
            });
          }}
        />
      ) : null}
      {editing ? <EditUserDrawer user={editing} onClose={() => setEditing(null)} /> : null}
      {placing ? <CentresDrawer user={placing} onClose={() => setPlacing(null)} /> : null}
      {pending ? (
        <ConfirmDialog
          open
          onClose={() => setPending(null)}
          onConfirm={() => act.mutate(pending)}
          loading={act.isPending}
          danger={pending.kind === 'deactivate'}
          title={confirmCopy[pending.kind].title}
          confirmLabel={confirmCopy[pending.kind].label}
          description={
            <>
              <p className="font-medium text-slate-800">
                {pending.user.name}, {formatIndianMobile(pending.user.phone)}
              </p>
              <p className="mt-1.5">{confirmCopy[pending.kind].body}</p>
            </>
          }
        />
      ) : null}
      {handOver ? (
        <NewLoginsDialog
          title={handOver.title}
          logins={handOver.logins}
          onClose={() => setHandOver(null)}
        />
      ) : null}
    </div>
  );
}

/** Roles the signed-in admin can give a staff account. */
function useStaffRoles(): Role[] {
  const session = useSession();
  const me = session.data?.user.role;
  return STAFF_ROLES.filter((r) => !!me && canManageRole(me, r));
}

const ROLE_HINT: Partial<Record<Role, string>> = {
  super_admin: 'Can do everything, including adding accounts and resetting passwords.',
  owner: 'Sees every centre, fees and reports. Cannot add accounts.',
  front_desk: 'Enquiries, fee collection and student records.',
  teacher: 'Their classes, attendance, homework and tests.',
};

function AddStaffDrawer({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (user: PublicUser, oneTimePassword: string) => void;
}) {
  const roles = useStaffRoles();
  const lookups = useLookups();
  const centres = lookups.data?.centres ?? [];
  const [form, setForm] = useState({ name: '', phone: '', role: 'teacher' as Role });
  const [centreIds, setCentreIds] = useState<number[]>([]);
  const placed = form.role === 'front_desk' || form.role === 'teacher';

  const create = useMutation({
    mutationFn: (body: CreateUserBody) => api.users.create(body),
    onSuccess: (res) => onCreated(res.user, res.oneTimePassword),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate({
      name: form.name,
      phone: form.phone,
      role: form.role,
      centreIds: placed && centreIds.length ? centreIds : undefined,
    });
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title="Add a staff member"
      description="The app makes a one-time password for them. They choose their own at first sign-in."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-staff" loading={create.isPending}>
            Add staff
          </Button>
        </>
      }
    >
      <form id="add-staff" className="space-y-4" onSubmit={onSubmit}>
        <Input
          label="Full name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
          autoFocus
        />
        <Input
          label="Mobile number"
          type="tel"
          inputMode="tel"
          prefix="+91"
          hint="They sign in with this number."
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          required
        />
        <Select
          label="Role"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
          options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          hint={ROLE_HINT[form.role]}
        />
        {placed && centres.length > 1 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Centres</p>
            {centres.map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                description={c.code}
                checked={centreIds.includes(c.id)}
                onChange={() =>
                  setCentreIds((ids) =>
                    ids.includes(c.id) ? ids.filter((i) => i !== c.id) : [...ids, c.id],
                  )
                }
              />
            ))}
            <p className="text-xs text-slate-500">Tick none to show every centre.</p>
          </div>
        ) : null}
        <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-200">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
          Students and parents are added with the admission form, so each parent is linked to their
          child.
        </div>
        <Alert>{create.error ? errorMessage(create.error) : null}</Alert>
      </form>
    </Drawer>
  );
}

function EditUserDrawer({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const session = useSession();
  const self = session.data?.user.id === user.id;
  const staffRoles = useStaffRoles();
  const staff = isStaffRole(user.role);
  const [form, setForm] = useState({
    name: user.name,
    phone: user.phone.slice(3),
    role: user.role,
  });
  const save = useSave({
    fn: (body: UpdateUserBody) => api.users.update(user.id, body),
    success: (u: PublicUser) => `${u.name} saved`,
    invalidate: [usersKey],
    onDone: onClose,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const body: UpdateUserBody = {};
    if (form.name.trim() !== user.name) body.name = form.name;
    if (`+91${form.phone.replace(/\D/g, '').slice(-10)}` !== user.phone) body.phone = form.phone;
    if (form.role !== user.role) body.role = form.role;
    if (!Object.keys(body).length) {
      onClose();
      return;
    }
    save.mutate(body);
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Edit ${user.name}`}
      description={ROLE_LABELS[user.role]}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-user" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-user" className="space-y-4" onSubmit={onSubmit}>
        <Input
          label="Full name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <Input
          label="Mobile number"
          type="tel"
          inputMode="tel"
          prefix="+91"
          hint="Their sign-in number changes too."
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          required
        />
        {staff && !self ? (
          <Select
            label="Role"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
            options={staffRoles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
            hint={ROLE_HINT[form.role]}
          />
        ) : null}
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Drawer>
  );
}

/** Ties a front-desk or teacher account to the centres they work at. */
function CentresDrawer({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const lookups = useLookups();
  const current = useQuery({
    queryKey: ['users', user.id, 'centres'],
    queryFn: () => api.get<StaffCentres>(`/users/${user.id}/centres`),
  });
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const chosen = picked ?? new Set(current.data?.centreIds ?? []);
  const centres = lookups.data?.centres ?? [];
  const toggle = (id: number) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const save = useSave({
    fn: (centreIds: number[]) => api.put<StaffCentres>(`/users/${user.id}/centres`, { centreIds }),
    success: (r) =>
      r.centreIds.length
        ? `${user.name} now sees ${r.centreIds.length === 1 ? 'one centre' : `${r.centreIds.length} centres`}`
        : `${user.name} now sees every centre`,
    invalidate: [['users', user.id, 'centres']],
    onDone: onClose,
  });

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Centres for ${user.name}`}
      description="Lists, dues and home-screen totals show only these centres. Tick none to show every centre."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={current.isPending}
            onClick={() => save.mutate([...chosen])}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
        {centres.length < 2 ? (
          <Alert tone="info" title="One centre so far">
            Tying staff to centres helps once you add a second branch under Academics.
          </Alert>
        ) : null}
        {centres.map((c) => (
          <Checkbox
            key={c.id}
            label={c.name}
            description={c.code}
            checked={chosen.has(c.id)}
            onChange={() => toggle(c.id)}
          />
        ))}
        <p className="text-sm text-slate-500">
          {chosen.size
            ? `Sees ${chosen.size === 1 ? 'one centre' : `${chosen.size} centres`}.`
            : 'Sees every centre.'}
        </p>
      </div>
    </Drawer>
  );
}
