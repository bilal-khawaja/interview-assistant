import type { Highlighter } from 'shiki';

const THEME = 'github-dark-default';
// Loaded up front, so the usual languages are coloured on first paint.
const COMMON_LANGS = ['python', 'javascript', 'typescript', 'tsx', 'jsx', 'json', 'bash', 'sql', 'java', 'cpp', 'go', 'html', 'css'];

let highlighterPromise: Promise<Highlighter> | undefined;
let highlighter: Highlighter | undefined;
/** Languages shiki cannot load; shown as plain text. */
const unsupported = new Set<string>();

export function getHighlighter() {
    highlighterPromise ??= import('shiki').then(async (shiki) => {
        highlighter = await shiki.createHighlighter({ themes: [THEME], langs: COMMON_LANGS });
        return highlighter;
    });
    return highlighterPromise;
}

/** Highlighted HTML straight away, or null while the highlighter or language is still loading. */
export function highlight(code: string, lang: string): string | null {
    if (!highlighter) return null;
    const known = lang === 'text' || highlighter.getLoadedLanguages().includes(lang);
    if (!known && !unsupported.has(lang)) return null;
    return highlighter.codeToHtml(code, { lang: known ? lang : 'text', theme: THEME });
}

export async function loadLanguage(lang: string): Promise<void> {
    const loaded = await getHighlighter();
    if (lang === 'text' || loaded.getLoadedLanguages().includes(lang)) return;
    const { bundledLanguages } = await import('shiki');
    try {
        if (!(lang in bundledLanguages)) throw new Error('unknown language');
        await loaded.loadLanguage(lang as keyof typeof bundledLanguages);
    } catch {
        unsupported.add(lang);
    }
}
