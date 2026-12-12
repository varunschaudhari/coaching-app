import { PAYMENT_MODE_LABELS, type Receipt } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { useParams } from 'react-router';
import { Alert, Button, Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDate, formatRupees } from '../lib/format';

/**
 * A GST tax receipt laid out for A4 or A5 printing. The browser's "Save as PDF" makes the
 * PDF, so no PDF library is needed on the server.
 */
export function ReceiptPage() {
  const { id } = useParams();
  const brand = useBranding();
  const receipt = useQuery({
    queryKey: ['fees', 'receipt', Number(id)],
    queryFn: () => api.get<Receipt>(`/receipts/${id}`),
  });

  if (receipt.isError) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <Alert tone="danger">{errorMessage(receipt.error)}</Alert>
      </div>
    );
  }
  const r = receipt.data;
  if (!r) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <Skeleton className="h-[40rem]" />
      </div>
    );
  }
  const interState = r.igst > 0;
  const half = r.gstRatePercent / 2;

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
        {r.cancelled ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="-rotate-12 rounded-xl border-4 border-red-500/60 px-8 py-2 text-5xl font-bold tracking-widest text-red-500/60">
              CANCELLED
            </span>
          </div>
        ) : null}

        <header className="flex items-start justify-between gap-6 border-b border-slate-200 pb-6">
          <div>
            {brand.branding.logoUrl ? (
              <img src={brand.branding.logoUrl} alt="" className="mb-3 h-12 w-auto" />
            ) : null}
            <h1 className="text-xl font-semibold text-slate-900">
              {r.institute.legalName || r.institute.name}
            </h1>
            <p className="mt-1 max-w-sm text-slate-500">{r.institute.address}</p>
            <p className="text-slate-500">
              {[r.institute.phone, r.institute.email].filter(Boolean).join(' · ')}
            </p>
            {r.institute.gstin ? (
              <p className="mt-2 font-medium">
                GSTIN <span className="tabular">{r.institute.gstin}</span>
                {r.institute.pan ? (
                  <span className="ml-3 text-slate-500">PAN {r.institute.pan}</span>
                ) : null}
              </p>
            ) : null}
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">
              Tax receipt
            </p>
            <p className="tabular mt-1 text-lg font-semibold text-slate-900">{r.receiptNo}</p>
            <p className="text-slate-500">{formatDate(r.issuedOn)}</p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-6 py-6">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
              Received from
            </p>
            <p className="mt-1 font-semibold text-slate-900">
              {r.student.guardianName ?? r.student.name}
            </p>
            <p className="text-slate-600">
              For {r.student.name} · <span className="tabular">{r.student.admissionNo}</span>
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Payment</p>
            <p className="mt-1 font-semibold text-slate-900">{PAYMENT_MODE_LABELS[r.mode]}</p>
            {r.reference ? <p className="tabular text-slate-600">Ref {r.reference}</p> : null}
            <p className="text-slate-500">
              Place of supply: {r.institute.state} ({r.institute.stateCode})
            </p>
          </div>
        </section>

        <table className="w-full">
          <thead>
            <tr className="border-y border-slate-200 text-xs text-slate-500">
              <th className="py-2 text-left font-medium">Description</th>
              <th className="py-2 text-left font-medium">SAC</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {r.lines.map((l, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className="py-2.5">{l.label}</td>
                <td className="py-2.5 text-slate-500">{r.sacCode}</td>
                <td className="py-2.5 text-right">{formatRupees(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 flex justify-end">
          <dl className="tabular w-72 space-y-1.5">
            <Row label="Taxable value" value={r.taxable} />
            {interState ? (
              <Row label={`IGST @ ${r.gstRatePercent}%`} value={r.igst} />
            ) : (
              <>
                <Row label={`CGST @ ${half}%`} value={r.cgst} />
                <Row label={`SGST @ ${half}%`} value={r.sgst} />
              </>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
              <dt>Total received</dt>
              <dd>{formatRupees(r.total, { decimals: true })}</dd>
            </div>
          </dl>
        </div>
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-slate-600 print:bg-transparent print:px-0">
          {r.amountInWords}
        </p>

        <footer className="mt-10 flex items-end justify-between gap-6 border-t border-slate-200 pt-6 text-xs text-slate-500">
          <p className="max-w-md">
            {r.footer}
            <br />
            This is a computer-generated receipt and needs no signature.
          </p>
          <p className="text-right">For {r.institute.name}</p>
        </footer>
      </article>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-slate-600">
      <dt>{label}</dt>
      <dd>{formatRupees(value, { decimals: true })}</dd>
    </div>
  );
}
