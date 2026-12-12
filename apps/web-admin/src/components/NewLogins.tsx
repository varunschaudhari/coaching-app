import { formatIndianMobile, ROLE_LABELS, type Role } from '@coaching/types';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, Button, Modal } from './ui';

export interface LoginToHandOver {
  name: string;
  role: Role;
  phone: string;
  oneTimePassword: string;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={done ? Check : Copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error('Could not copy. Select the text and copy it by hand.');
        }
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  );
}

/**
 * Shows the one-time passwords the app just made. They are shown here once and never kept, so
 * the admin hands them over in person; each person picks their own password at first sign-in.
 */
export function NewLoginsDialog({
  title,
  logins,
  onClose,
}: {
  title: string;
  logins: LoginToHandOver[];
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description="Give each person their mobile number and one-time password. They choose their own password the first time they sign in."
      footer={<Button onClick={onClose}>Done, I have noted them</Button>}
    >
      <div className="space-y-3">
        {logins.map((l) => (
          <div
            key={l.phone}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <span className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-brand-100">
              <KeyRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">
                {l.name}{' '}
                <span className="text-xs font-normal text-slate-500">{ROLE_LABELS[l.role]}</span>
              </p>
              <p className="tabular text-sm text-slate-500">{formatIndianMobile(l.phone)}</p>
            </div>
            <code className="rounded-lg bg-white px-3 py-1.5 font-mono text-base tracking-wider text-slate-900 shadow-sm ring-1 ring-slate-200 select-all">
              {l.oneTimePassword}
            </code>
            <CopyButton
              text={`${formatIndianMobile(l.phone)}\n${l.oneTimePassword}`}
              label="Copy"
            />
          </div>
        ))}
        <Alert tone="warning">
          These passwords are shown only now. If one is lost, reset the password from Users & staff.
        </Alert>
      </div>
    </Modal>
  );
}
