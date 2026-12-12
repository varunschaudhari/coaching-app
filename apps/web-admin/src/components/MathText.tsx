import katex from 'katex';
import 'katex/dist/katex.min.css';
import { memo, useMemo } from 'react';
import { cn } from './ui/cn';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Splits text into plain parts and maths between $…$ (inline) or $$…$$ (display). A dollar
 * sign written as \$ stays a dollar sign.
 */
export function renderMath(text: string): string {
  const out: string[] = [];
  const re = /\$\$([\s\S]+?)\$\$|(?<!\\)\$((?:\\\$|[^$\n])+?)\$/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    out.push(escape(text.slice(last, m.index).replace(/\\\$/g, '$')));
    const display = m[1] !== undefined;
    const tex = (display ? m[1] : m[2])!;
    // trust: false and no raw HTML keep pasted text from running anything.
    out.push(
      katex.renderToString(tex, {
        displayMode: display,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
        output: 'html',
      }),
    );
    last = m.index + m[0].length;
  }
  out.push(escape(text.slice(last).replace(/\\\$/g, '$')));
  return out.join('').replace(/\n/g, '<br />');
}

/** Question text with maths. Use it anywhere a question, option or solution is shown. */
export const MathText = memo(function MathText({
  text,
  className,
  as: Tag = 'div',
}: {
  text: string;
  className?: string;
  as?: 'div' | 'span';
}) {
  const html = useMemo(() => renderMath(text), [text]);
  return (
    <Tag
      className={cn('math-text leading-relaxed [&_.katex-display]:my-2', className)}
      // The HTML is built from escaped text and KaTeX output only.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
