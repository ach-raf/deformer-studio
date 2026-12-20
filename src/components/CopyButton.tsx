import { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { cx } from '../lib/format';

interface Props {
  text: string;
  label?: string;
  className?: string;
}

export function CopyButton({ text, label, className }: Props) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(text);
    setState(ok ? 'copied' : 'failed');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1800);
  };

  const title = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed — select the text and copy manually' : label ?? 'Copy';

  return (
    <button type="button" className={cx('copy-btn', state === 'copied' && 'is-copied', className)} onClick={handleCopy} title={title} aria-label={title}>
      {state === 'copied' ? <Check size={14} /> : state === 'failed' ? <X size={14} /> : <Copy size={14} />}
      {label ? <span>{state === 'copied' ? 'Copied' : label}</span> : null}
    </button>
  );
}

interface CodeBlockProps {
  code: string;
  label?: string;
  className?: string;
}

export function CodeBlock({ code, label, className }: CodeBlockProps) {
  return (
    <div className={cx('code-block', className)}>
      <div className="code-block-main">
        {label ? <span className="code-label">{label}</span> : null}
        <code>{code}</code>
      </div>
      <CopyButton text={code} />
    </div>
  );
}
