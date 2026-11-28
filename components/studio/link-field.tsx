import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** "irsal.ai/e/0406e272…" for an immutable slug; a custom alias reads in full. */
export function linkLabel(url: string) {
  const plain = url.replace(/^https?:\/\//, '');
  return plain.replace(/\/e\/([0-9a-f]{8})-[0-9a-f-]{27}$/i, '/e/$1…');
}

/** The public link as one control: a field with Copy inside its end, as wide as its group. */
export function LinkField({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="ds-link-field">
      <span className="ds-link-field-text" title={url}>
        {linkLabel(url)}
      </span>
      <button
        type="button"
        className="ds-link-field-copy"
        aria-label={copied ? 'Link copied' : 'Copy link'}
        onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
      <output className="sr-only">{copied ? 'Link copied.' : ''}</output>
    </div>
  );
}
