import { isValidElement, useEffect, useMemo, useState } from 'react';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { getHighlighter, highlight, loadLanguage } from '@/lib/shiki';

function getText(node: React.ReactNode): string {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(getText).join('');
    if (isValidElement<{ children?: React.ReactNode }>(node)) {
        return getText(node.props.children);
    }
    return '';
}

function getCodeInfo(children: React.ReactNode) {
    if (!isValidElement<{ className?: string; children?: React.ReactNode }>(children)) {
        return { code: getText(children), lang: 'text' };
    }
    const lang = /language-(\w+)/.exec(children.props.className ?? '')?.[1] ?? 'text';
    return { code: getText(children.props.children), lang };
}

// Started as soon as chat code is on screen, not at the first code block.
void getHighlighter();

export function StreamingCodeBlock({ children }: React.ComponentProps<'pre'>) {
    const { code, lang } = getCodeInfo(children);
    const [loads, setLoads] = useState(0);
    const [copied, setCopied] = useState(false);
    // Worked out while rendering, so a loaded language never shows a plain frame first.
    const html = useMemo(() => highlight(code, lang), [code, lang, loads]);
    const waiting = html === null;

    useEffect(() => {
        if (!waiting) return;
        let cancelled = false;
        void loadLanguage(lang).then(() => {
            if (!cancelled) setLoads((n) => n + 1);
        });
        return () => {
            cancelled = true;
        };
    }, [lang, waiting]);

    const handleCopy = async () => {
        await navigator.clipboard.writeText(code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    return (
        <div className="code-block">
            <div className="code-block-header">
                <span>{lang}</span>
                <button type="button" onClick={handleCopy} aria-label="Copy code" className="code-block-copy">
                    {copied ? <IconCheck className="size-3.5" /> : <IconCopy className="size-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                </button>
            </div>
            {html ? (
                <div dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
                <pre>
                    <code>{code}</code>
                </pre>
            )}
        </div>
    );
}
