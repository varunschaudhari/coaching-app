import type { Question, TestDetail } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { MathText } from '../components/MathText';
import { Alert, Button, Skeleton, Toggle } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';

/** A generated paper waits here between the generator and this page. */
export const PAPER_DRAFT_KEY = 'paper-draft';

export interface PaperDraft {
  title: string;
  durationMinutes: number;
  questions: Question[];
}

interface Printable {
  title: string;
  date: string | null;
  durationMinutes: number;
  instructions: string | null;
  questions: Array<Question & { printMarks: number; printNegative: number }>;
}

function readDraft(): Printable | null {
  try {
    const raw = sessionStorage.getItem(PAPER_DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as PaperDraft;
    return {
      title: d.title,
      date: null,
      durationMinutes: d.durationMinutes,
      instructions: null,
      questions: d.questions.map((q) => ({ ...q, printMarks: q.marks, printNegative: q.negative })),
    };
  } catch {
    return null;
  }
}

/**
 * A question paper laid out for A4, from a saved online test or from the generator.
 * "Save as PDF" in the print dialog makes the PDF. The answer key prints on its own page.
 */
export function PaperPrintPage() {
  const [params] = useSearchParams();
  const testId = Number(params.get('test')) || null;
  const brand = useBranding();
  const [answers, setAnswers] = useState(params.get('answers') === '1');
  const [solutions, setSolutions] = useState(false);
  const test = useQuery({
    queryKey: ['exams', 'test', testId],
    queryFn: () => api.get<TestDetail>(`/tests/${testId}`),
    enabled: !!testId,
  });
  const [draft] = useState(readDraft);

  const paper: Printable | null = testId
    ? test.data
      ? {
          title: test.data.name,
          date: test.data.date,
          durationMinutes: test.data.durationMinutes,
          instructions: test.data.instructions,
          questions: test.data.questions.map((q) => ({
            ...q,
            printMarks: q.testMarks,
            printNegative: q.testNegative,
          })),
        }
      : null
    : draft;

  if (test.isError) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <Alert tone="danger">{errorMessage(test.error)}</Alert>
      </div>
    );
  }
  if (!paper) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        {testId ? (
          <Skeleton className="h-[40rem]" />
        ) : (
          <Alert tone="warning">
            There is no paper to print. Generate one first, then press Print.
          </Alert>
        )}
      </div>
    );
  }

  const total = paper.questions.reduce((n, q) => n + q.printMarks, 0);
  const sections: Array<{ subject: string; items: Printable['questions'] }> = [];
  for (const q of paper.questions) {
    const last = sections.at(-1);
    if (last && last.subject === q.subjectName) last.items.push(q);
    else sections.push({ subject: q.subjectName, items: [q] });
  }
  let n = 0;
  const numbered = sections.map((s) => ({ ...s, items: s.items.map((q) => ({ q, no: ++n })) }));
  const negatives = paper.questions.some((q) => q.printNegative > 0);

  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <Button variant="ghost" icon={ArrowLeft} onClick={() => window.history.back()}>
          Back
        </Button>
        <div className="flex flex-wrap items-center gap-5">
          <Toggle checked={answers} onChange={setAnswers} label="Answer key" />
          {answers ? (
            <Toggle checked={solutions} onChange={setSolutions} label="Solutions" />
          ) : null}
          <Button icon={Printer} onClick={() => window.print()}>
            Print or save as PDF
          </Button>
        </div>
      </div>

      <article className="mx-auto max-w-4xl rounded-2xl bg-white p-10 text-[13px] leading-relaxed text-slate-900 shadow-card print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        <header className="border-b-2 border-slate-900 pb-4 text-center">
          {brand.branding.logoUrl ? (
            <img src={brand.branding.logoUrl} alt="" className="mx-auto mb-2 h-10 w-auto" />
          ) : null}
          <p className="text-lg font-bold uppercase tracking-wide">{brand.institute.name}</p>
          <h1 className="mt-1 text-base font-semibold">{paper.title}</h1>
          <div className="mt-3 flex justify-between text-xs font-medium">
            <span>
              Time:{' '}
              {Math.floor(paper.durationMinutes / 60)
                ? `${Math.floor(paper.durationMinutes / 60)} h `
                : ''}
              {paper.durationMinutes % 60 ? `${paper.durationMinutes % 60} min` : ''}
            </span>
            {paper.date ? <span>{formatDate(paper.date)}</span> : null}
            <span>Maximum marks: {total}</span>
          </div>
        </header>
        <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-1 border-b border-slate-300 pb-3 text-xs">
          <p>Name: ______________________________</p>
          <p>Roll no: ____________</p>
        </div>
        <section className="mt-3 text-xs text-slate-700">
          <p className="font-semibold">Instructions</p>
          <ol className="ml-4 list-decimal">
            <li>
              There are {paper.questions.length} questions
              {sections.length > 1 ? ` in ${sections.length} sections` : ''}.
            </li>
            {negatives ? (
              <li>Wrong answers to objective questions lose marks, as shown next to each.</li>
            ) : null}
            <li>For questions marked “one or more”, all the correct options must be chosen.</li>
            {paper.instructions ? (
              <li className="whitespace-pre-line">{paper.instructions}</li>
            ) : null}
          </ol>
        </section>

        {numbered.map((s) => (
          <section key={s.subject} className="mt-6">
            {numbered.length > 1 ? (
              <h2 className="mb-3 border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wide">
                {s.subject}
              </h2>
            ) : null}
            <ol className="space-y-5">
              {s.items.map(({ q, no }) => (
                <li key={q.id} className="break-inside-avoid">
                  <div className="flex gap-3">
                    <span className="w-7 shrink-0 font-semibold">{no}.</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-4">
                        <MathText text={q.text} />
                        <span className="shrink-0 text-[11px] text-slate-500">
                          [{q.printMarks}
                          {q.printNegative ? `, −${q.printNegative}` : ''}]
                        </span>
                      </div>
                      {q.type === 'multiple' ? (
                        <p className="text-[11px] italic text-slate-500">One or more correct</p>
                      ) : null}
                      {q.options.length ? (
                        <ol className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1">
                          {q.options.map((o) => (
                            <li key={o.key} className="flex gap-2">
                              <span className="font-medium">({o.key})</span>
                              <MathText as="span" text={o.text} />
                            </li>
                          ))}
                        </ol>
                      ) : q.type === 'numeric' ? (
                        <p className="mt-2 text-[11px] text-slate-500">Answer: ____________</p>
                      ) : (
                        <div className="mt-2 h-24 border-b border-dashed border-slate-300" />
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}

        {answers ? (
          <section className="mt-10 break-before-page border-t-2 border-slate-900 pt-4">
            <h2 className="text-sm font-bold uppercase tracking-wide">Answer key</h2>
            {solutions ? (
              <ol className="mt-3 space-y-3">
                {numbered.flatMap((s) =>
                  s.items.map(({ q, no }) => (
                    <li key={q.id} className="break-inside-avoid">
                      <p className="font-semibold">
                        {no}. {q.type === 'numeric' ? q.numericAnswer : q.correct.join(', ') || '—'}
                      </p>
                      {q.solution ? (
                        <MathText text={q.solution} className="text-slate-700" />
                      ) : null}
                    </li>
                  )),
                )}
              </ol>
            ) : (
              <div className="mt-3 grid grid-cols-5 gap-x-6 gap-y-1 tabular">
                {numbered.flatMap((s) =>
                  s.items.map(({ q, no }) => (
                    <p key={q.id}>
                      <span className="text-slate-500">{no}.</span>{' '}
                      <span className="font-semibold">
                        {q.type === 'numeric'
                          ? q.numericAnswer
                          : q.type === 'subjective'
                            ? '—'
                            : q.correct.join(',')}
                      </span>
                    </p>
                  )),
                )}
              </div>
            )}
          </section>
        ) : null}
      </article>
    </div>
  );
}
