import {
  formatIndianMobile,
  isStaffRole,
  ROLE_LABELS,
  ROLES,
  type CreateUserBody,
  type Role,
} from '@coaching/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button, Card, ErrorText, Field } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useCan } from '../lib/session';

export function UsersPage() {
  const canManage = useCan('users.manage');
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.users.list() });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Users</h1>
      {canManage ? <CreateUserForm /> : null}
      <Card>
        {users.isPending ? <p className="text-sm text-slate-500">Loading…</p> : null}
        <ErrorText>{users.error ? errorMessage(users.error) : null}</ErrorText>
        {users.data ? (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Mobile</th>
                <th className="py-2 font-medium">Role</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {users.data.users.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2">{u.name}</td>
                  <td className="py-2">{formatIndianMobile(u.phone)}</td>
                  <td className="py-2">{ROLE_LABELS[u.role]}</td>
                  <td className="py-2">{u.isActive ? 'Active' : 'Inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Card>
    </div>
  );
}

function CreateUserForm() {
  const canManageStaff = useCan('staff.manage');
  const queryClient = useQueryClient();
  const roles = ROLES.filter((r) => canManageStaff || !isStaffRole(r));
  const [form, setForm] = useState<{ name: string; phone: string; role: Role; password: string }>({
    name: '',
    phone: '',
    role: 'student',
    password: '',
  });
  const staff = isStaffRole(form.role);

  const create = useMutation({
    mutationFn: (body: CreateUserBody) => api.users.create(body),
    onSuccess: () => {
      setForm({ name: '', phone: '', role: form.role, password: '' });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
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
    <Card title="Add a user">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
        <Field
          label="Name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <Field
          label="Mobile number"
          type="tel"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          required
        />
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Role</span>
          <select
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        {staff ? (
          <Field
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
        <div className="sm:col-span-2 space-y-3">
          <ErrorText>{create.error ? errorMessage(create.error) : null}</ErrorText>
          {create.isSuccess ? <p className="text-sm text-green-700">User added.</p> : null}
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Adding…' : 'Add user'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
