import { IconDeviceDesktop, IconMoon, IconSun } from '@tabler/icons-react';
import { useThemeSetting, type Theme as ThemeValue } from '@/lib/use-theme-setting';
import { cn } from '@/lib/utils';

const OPTIONS = {
    light: { label: 'Light', icon: IconSun },
    dark: { label: 'Dark', icon: IconMoon },
    system: { label: 'System', icon: IconDeviceDesktop },
} as const;

const SIZES = {
    sm: { button: 'h-5 w-7', icon: 'size-3' },
    md: { button: 'h-6 w-8', icon: 'size-3.5' },
} as const;

/** Segmented theme switch. Icons only; each name is the button's tooltip and accessible label. */
export function Theme({
    size = 'md',
    themes = ['light', 'dark', 'system'],
}: {
    size?: keyof typeof SIZES;
    themes?: ThemeValue[];
}) {
    const [theme, setTheme] = useThemeSetting();

    return (
        <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-full border bg-muted p-0.5">
            {/* The highlight behind the chosen option. Options are equal width, so it slides by whole widths. */}
            <span
                aria-hidden
                className={cn(
                    'pointer-events-none absolute rounded-full bg-background shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                    SIZES[size].button,
                )}
                style={{ transform: `translateX(${themes.indexOf(theme) * 100}%)` }}
            />
            {themes.map((value) => {
                const { label, icon: Icon } = OPTIONS[value];
                const checked = theme === value;

                return (
                    <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        aria-label={label}
                        title={label}
                        onClick={() => setTheme(value)}
                        className={cn(
                            'flex cursor-pointer items-center justify-center rounded-full transition-colors duration-200 focus-visible:outline-2',
                            SIZES[size].button,
                            checked ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        <Icon className={SIZES[size].icon} />
                    </button>
                );
            })}
        </div>
    );
}
