import { QUESTION_TYPE_LABELS, type ImportResult, type QuestionType } from '@coaching/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileUp, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { examsKey } from './exams';
import { Alert, Badge, Button, Modal, Textarea } from './ui';

/**
 * Bulk import from a CSV made in Excel or Google Sheets. The file is checked first and
 * nothing is added until the person confirms; questions already in the bank are skipped.
 */
export function QuestionImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: () => api.post<ImportResult>('/questions/import', { csv, dryRun: true }),
  });
  const run = useMutation({
    mutationFn: () => api.post<ImportResult>('/questions/import', { csv, dryRun: false }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: examsKey });
      await qc.invalidateQueries({ queryKey: ['exams'] });
      toast.success(`Added ${r.created} questions to the bank`);
      onClose();
    },
  });
  const result = check.data;

  const template = async () => {
    const res = await api.raw('/questions/import-template.csv');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'question-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const readFile = async (f: File) => {
    if (f.size > 2_000_000) {
      toast.error('The file is over 2 MB. Split it into smaller files.');
      return;
    }
    setFileName(f.name);
    setCsv(await f.text());
    check.reset();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="Import questions"
      description="Fill the template in Excel or Google Sheets, save it as CSV, and upload it here. Maths can use $…$ like in the editor."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {result?.valid ? (
            <Button icon={Upload} loading={run.isPending} onClick={() => run.mutate()}>
              Add {result.valid} questions
            </Button>
          ) : (
            <Button loading={check.isPending} disabled={!csv.trim()} onClick={() => check.mutate()}>
              Check the file
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon={Download} onClick={() => void template()}>
            Download the template
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={FileUp}
            onClick={() => fileInput.current?.click()}
          >
            {fileName ? 'Choose another file' : 'Choose a CSV file'}
          </Button>
          {fileName ? <span className="text-sm text-slate-600">{fileName}</span> : null}
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void readFile(f);
              e.target.value = '';
            }}
          />
        </div>
        {!fileName ? (
          <Textarea
            label="Or paste the rows"
            rows={6}
            value={csv}
            onChange={(e) => {
              setCsv(e.target.value);
              check.reset();
            }}
            placeholder="subject,chapter,topic,type,difficulty,question,option_a,option_b,option_c,option_d,option_e,option_f,answer,tolerance,solution,marks,negative,tags,source"
            className="font-mono text-xs"
          />
        ) : null}
        <p className="text-xs text-slate-500">
          Type is single, multiple, numeric or subjective. Answer is the option letter (B), letters
          for multiple (A,C) or the number. Subject and chapter names must match the ones set up
          under Courses.
        </p>
        {check.isError ? <Alert tone="danger">{errorMessage(check.error)}</Alert> : null}
        {run.isError ? <Alert tone="danger">{errorMessage(run.error)}</Alert> : null}
        {result ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="success">{result.valid} ready</Badge>
              {result.duplicates ? (
                <Badge tone="neutral">{result.duplicates} already in the bank</Badge>
              ) : null}
              {result.invalid ? <Badge tone="danger">{result.invalid} with problems</Badge> : null}
            </div>
            {result.invalid ? (
              <Alert tone="warning">
                Rows with problems are skipped. Fix them in the sheet and import that file again
                later; the rows added now will be skipped as duplicates.
              </Alert>
            ) : null}
            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Row</th>
                    <th className="px-3 py-2 font-medium">Question</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.rows.map((r) => (
                    <tr key={r.row} className="align-top">
                      <td className="px-3 py-2 tabular text-slate-500">{r.row}</td>
                      <td className="px-3 py-2">
                        {r.preview ? (
                          <>
                            <p className="line-clamp-2 text-slate-800">{r.preview.text}</p>
                            <p className="text-xs text-slate-500">
                              {[
                                r.preview.subject,
                                r.preview.chapter,
                                QUESTION_TYPE_LABELS[r.preview.type as QuestionType],
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </>
                        ) : (
                          <ul className="list-disc pl-4 text-xs text-red-700">
                            {r.errors.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.ok ? (
                          <CheckCircle2 className="size-4 text-emerald-600" aria-label="Ready" />
                        ) : r.duplicateOf !== null ? (
                          <Badge tone="neutral">Duplicate</Badge>
                        ) : (
                          <Badge tone="danger">Skipped</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
