import { formatBytes, MAX_UPLOAD_BYTES, type FileRef } from '@coaching/types';
import { FileImage, FileSpreadsheet, FileText, Paperclip, UploadCloud, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cn, Spinner } from './ui';

const ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.m4a,.mp3,.aac,.webm,.ogg';

function FileIcon({ mime }: { mime: string }) {
  const cls = 'size-4 shrink-0 text-brand-600';
  if (mime.startsWith('image/')) return <FileImage className={cls} />;
  if (mime.includes('sheet') || mime.includes('excel')) return <FileSpreadsheet className={cls} />;
  return <FileText className={cls} />;
}

/** Opens a file in a new tab (pictures and PDFs) or downloads it, with the session's auth. */
export async function openFile(f: FileRef) {
  // Open the tab first so pop-up blockers allow it, then point it at the file.
  const tab = window.open('', '_blank');
  try {
    const res = await api.raw(`/files/${f.id}`);
    const href = URL.createObjectURL(await res.blob());
    if (tab && (f.mime.startsWith('image/') || f.mime === 'application/pdf')) {
      tab.location.href = href;
    } else {
      tab?.close();
      Object.assign(document.createElement('a'), { href, download: f.name }).click();
    }
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

export function FileChip({ file, onRemove }: { file: FileRef; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white py-1.5 pr-2 pl-2.5 text-sm shadow-xs">
      <FileIcon mime={file.mime} />
      <button
        type="button"
        onClick={() => void openFile(file)}
        className="min-w-0 truncate font-medium text-slate-700 hover:text-brand-700 hover:underline"
        title={file.name}
      >
        {file.name}
      </button>
      <span className="shrink-0 text-xs text-slate-400">{formatBytes(file.size)}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${file.name}`}
          onClick={onRemove}
          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </span>
  );
}

export function FileList({ files }: { files: FileRef[] }) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <FileChip key={f.id} file={f} />
      ))}
    </div>
  );
}

/** A drop zone that uploads straight away and keeps the list of uploaded files. */
export function FileUpload({
  value,
  onChange,
  max = 10,
  label = 'Attachments',
}: {
  value: FileRef[];
  onChange: (files: FileRef[]) => void;
  max?: number;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    const picked = [...list].slice(0, Math.max(0, max - value.length));
    if (picked.length < list.length) toast.warning(`You can attach up to ${max} files.`);
    const added: FileRef[] = [];
    for (const file of picked) {
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`${file.name} is larger than 10 MB.`);
        continue;
      }
      setBusy((n) => n + 1);
      try {
        const form = new FormData();
        form.append('file', file, file.name);
        const res = await api.raw('/files', { method: 'POST', body: form });
        added.push((await res.json()) as FileRef);
      } catch (e) {
        toast.error(`${file.name}: ${errorMessage(e)}`);
      } finally {
        setBusy((n) => n - 1);
      }
    }
    if (added.length) onChange([...value, ...added]);
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void add(e.dataTransfer.files);
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          'flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition',
          over ? 'border-brand-400 bg-brand-50' : 'border-slate-200 bg-slate-50/60',
        )}
      >
        {busy ? (
          <Spinner className="size-5 text-brand-600" />
        ) : (
          <UploadCloud className="size-6 text-slate-400" />
        )}
        <p className="text-sm text-slate-600">
          Drop files here or{' '}
          <button
            type="button"
            className="font-medium text-brand-700 hover:underline"
            onClick={() => input.current?.click()}
          >
            choose files
          </button>
        </p>
        <p className="text-xs text-slate-400">PDF, pictures or Office files, up to 10 MB each</p>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {value.length ? (
        <div className="flex flex-wrap gap-2">
          {value.map((f) => (
            <FileChip
              key={f.id}
              file={f}
              onRemove={() => onChange(value.filter((x) => x.id !== f.id))}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function AttachmentCount({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
      <Paperclip className="size-3" />
      {count}
    </span>
  );
}
