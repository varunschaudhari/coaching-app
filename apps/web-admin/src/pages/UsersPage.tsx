import {
  formatIndianMobile,
  isStaffRole,
  ROLE_LABELS,
  ROLES,
  type CreateUserBody,
  type PublicUser,
  type Role,
  type StaffCentres,
} from '@coaching/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, UserPlus, Users } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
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
import { useCan } from '../lib/session';
import { useLookups, useSave } from '../lib/hooks';

const ROLE_TONE: Record<Role, Tone> = {
  owner: 'brand',
  front_desk: 'info',
  teacher: 'success',
  student: 'neutral',
  parent: 'warning',
};

type Filter = 'all' | 'staff' | Role;

export function UsersPage() {
  const canManage = useCan('users.manage');
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.users.list() });
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const canStaff = useCan('staff.manage');
  const [placing, setPlacing] = useState<PublicUser | null>(null);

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

  const columns: Column<PublicUser>[] = [
    {
      key: 'name',
      header: 'Name',
      sort: (u) => u.name.toLowerCase(),
      cell: (u) => (
        <div className="flex items-center gap-3">
          <Avatar name={u.name} size="sm" />
          <span className="font-medium text-slate-900">{u.name}</span>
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
    ...(canStaff
      ? [
          {
            key: 'centres',
            header: '',
            align: 'right' as const,
            cell: (u: PublicUser) =>
              u.role === 'front_desk' || u.role === 'teacher' ? (
                <Button size="sm" variant="ghost" icon={Building2} onClick={() => setPlacing(u)}>
                  Centres
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title="Users & staff"
        description="Everyone who can sign in. Students and parents are usually added through admissions."
        actions={
          canManage ? (
            <Button icon={UserPlus} onClick={() => setAdding(true)}>
              Add user
            </Button>
          ) : null
        }
      />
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
      {canManage ? <AddUserDrawer open={adding} onClose={() => setAdding(false)} /> : null}
      {placing ? <CentresDrawer user={placing} onClose={() => setPlacing(null)} /> : null}
    </div>
  );
}

function AddUserDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const canManageStaff = useCan('staff.manage');
  const queryClient = useQueryClient();
  const roles = ROLES.filter((r) => canManageStaff || !isStaffRole(r));
  const empty = { name: '', phone: '', role: 'teacher' as Role, password: '' };
  const [form, setForm] = useState(canManageStaff ? empty : { ...empty, role: 'student' as Role });
  const staff = isStaffRole(form.role);

  const create = useMutation({
    mutationFn: (body: CreateUserBody) => api.users.create(body),
    onSuccess: (user) => {
      toast.success(`${user.name} added`);
      setForm({ ...empty, role: form.role });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate({
      name: form.name,
      phone: form.phone,
      role: form.role,
      password: staff ? form.password : undefined,
    });
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Add a user"
      description="They sign in with this mobile number."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-user" loading={create.isPending}>
            Add user
          </Button>
        </>
      }
    >
      <form id="add-user" className="space-y-4" onSubmit={onSubmit}>
        <Input
          label="Full name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <Input
          label="Mobile number"
          type="tel"
          prefix="+91"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          required
        />
        <Select
          label="Role"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
          options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
        />
        {staff ? (
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            hint="Staff sign in with a code and this password. At least 10 characters."
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        ) : null}
        <Alert>{create.error ? errorMessage(create.error) : null}</Alert>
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
