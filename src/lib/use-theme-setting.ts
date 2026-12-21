import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'ui.theme';
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function readStoredTheme(): Theme {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'dark' || stored === 'system' ? stored : 'light';
}

function isDark(theme: Theme) {
    return theme === 'dark' || (theme === 'system' && systemDark.matches);
}

function paint(dark: boolean) {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

function applyTheme(theme: Theme) {
    paint(isDark(theme));
}

// Applied on import so the first paint already uses the stored theme.
applyTheme(readStoredTheme());
// Follows the operating system while "system" is chosen, on any page.
systemDark.addEventListener('change', () => applyTheme(readStoredTheme()));

export function useThemeSetting() {
    const [theme, setTheme] = useState<Theme>(readStoredTheme);

    useEffect(() => {
        localStorage.setItem(STORAGE_KEY, theme);
        applyTheme(theme);
    }, [theme]);

    return [theme, setTheme] as const;
}
