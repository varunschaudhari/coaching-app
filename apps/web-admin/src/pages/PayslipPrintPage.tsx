import { PAY_TYPE_LABELS, monthLabel, type PayslipDetail } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { useParams } from 'react-router';
import { Alert, Button, Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDate, formatRupees } from '../lib/format';

const MODE: Record<string, string> = {
  bank_transfer: 'Bank transfer',
  upi: 'UPI',
  cash: 'Cash',
  cheque: 'Cheque',
};

/** A payslip laid out for A4. "Save as PDF" in the print dialog makes the PDF. */
export function PayslipPrintPage() {
  const { id } = useParams();
  const brand = useBranding();
  const slip = useQuery({
    queryKey: ['payroll', 'payslip', Number(id)],
    queryFn: () => api.get<PayslipDetail>(`/payslips/${id}`),
  });
  if (slip.isError)
    return (
      <div className="mx-auto max-w-xl p-8">
        <Alert tone="danger">{errorMessage(slip.error)}</Alert>
      </div>
    );
  const p = slip.data;
  if (!p)
    return (
      <div className="mx-auto max-w-3xl p-8">
        <Skeleton className="h-[40rem]" />
      </div>
    );
  const l = p.lectures;
  const deductions = p.lines.filter((x) => x.kind === 'deduction');
  const earnings = p.lines.filter((x) => x.kind !== 'deduction');

  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between px-4 print:hidden">
        <Button variant="ghost" icon={ArrowLeft} onClick={() => window.history.back()}>
          Back
        </Button>
        <Button icon={Printer} onClick={() => window.print()}>
          Print or save as PDF
        </Button>
      </div>
      <article className="relative mx-auto max-w-3xl overflow-hidden rounded-2xl bg-white p-10 text-sm text-slate-800 shadow-card print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        {p.status === 'draft' ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="-rotate-12 rounded-xl border-4 border-amber-500/50 px-8 py-2 text-5xl font-bold tracking-widest text-amber-500/50">
              DRAFT
            </span>
          </div>
        ) : null}
        <header className="flex items-start justify-between gap-6 border-b border-slate-200 pb-6">
          <div>
            {brand.branding.logoUrl ? (
              <img src={brand.branding.logoUrl} alt="" className="mb-3 h-12 w-auto" />
            ) : null}
            <h1 className="text-xl font-semibold text-slate-900">{p.institute.name}</h1>
            {p.institute.address ? (
              <p className="mt-1 max-w-sm text-slate-500">{p.institute.address}</p>
            ) : null}
            {p.institute.pan ? <p className="mt-1 text-slate-500">PAN {p.institute.pan}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">
              Payslip
            </p>
            <p className="mt-1 text-lg font-semibold text-slate-900">{monthLabel(p.month)}</p>
            <p className="tabular text-slate-500">
              No. PS-{p.month.replace('-', '')}-{p.id}
            </p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-6 py-6">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Paid to</p>
            <p className="mt-1 font-semibold text-slate-900">{p.teacherName}</p>
            <p className="tabular text-slate-600">{p.teacherPhone}</p>
            <p className="text-slate-600">{PAY_TYPE_LABELS[p.payType]}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Classes</p>
            <p className="mt-1 text-slate-700">
              {l.offline} at the centre ({(l.offlineMinutes / 60).toFixed(1)} h) · {l.online} online
              ({(l.onlineMinutes / 60).toFixed(1)} h)
            </p>
            {l.substitute ? (
              <p className="text-slate-500">{l.substitute} covering for others</p>
            ) : null}
            {p.paidOn ? (
              <p className="mt-1 text-slate-600">
                Paid {formatDate(p.paidOn)} by {MODE[p.paymentMode ?? ''] ?? p.paymentMode}
                {p.reference ? ` · Ref ${p.reference}` : ''}
              </p>
            ) : null}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-8">
          <table className="w-full self-start">
            <thead>
              <tr className="border-y border-slate-200 text-xs text-slate-500">
                <th className="py-2 text-left font-medium">Earnings</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {earnings.map((x, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2">
                    {x.label}
                    {x.quantity !== null && x.rate !== null ? (
                      <span className="block text-xs text-slate-500">
                        {x.quantity} × {formatRupees(x.rate)}
                      </span>
                    ) : null}
                  </td>
                  <td className="tabular py-2 text-right">{formatRupees(x.amount)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2">Gross</td>
                <td className="tabular py-2 text-right">{formatRupees(p.gross)}</td>
              </tr>
            </tbody>
          </table>
          <table className="w-full self-start">
            <thead>
              <tr className="border-y border-slate-200 text-xs text-slate-500">
                <th className="py-2 text-left font-medium">Deductions</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {deductions.map((x, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2">{x.label}</td>
                  <td className="tabular py-2 text-right">{formatRupees(x.amount)}</td>
                </tr>
              ))}
              <tr className="border-b border-slate-100">
                <td className="py-2">TDS at {p.rule.tdsPercent}%</td>
                <td className="tabular py-2 text-right">{formatRupees(p.tds)}</td>
              </tr>
              {p.advances ? (
                <tr className="border-b border-slate-100">
                  <td className="py-2">Advance taken back</td>
                  <td className="tabular py-2 text-right">{formatRupees(p.advances)}</td>
                </tr>
              ) : null}
              <tr className="font-semibold">
                <td className="py-2">Total</td>
                <td className="tabular py-2 text-right">{formatRupees(p.gross - p.net)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-8 flex items-center justify-between rounded-xl bg-brand-50 px-6 py-4">
          <span className="font-medium text-brand-900">Net pay</span>
          <span className="tabular text-2xl font-semibold text-brand-900">
            {formatRupees(p.net)}
          </span>
        </div>
        {p.advanceOutstanding ? (
          <p className="mt-3 text-xs text-slate-500">
            Advance still owed after this payslip: {formatRupees(p.advanceOutstanding)}
          </p>
        ) : null}
        {p.note ? <p className="mt-4 text-slate-600">{p.note}</p> : null}
        <footer className="mt-10 border-t border-slate-200 pt-4 text-xs text-slate-400">
          A computer-made payslip; no signature needed. TDS is deposited against the PAN you gave us
          and shows in your Form 26AS.
        </footer>
      </article>
    </div>
  );
}
