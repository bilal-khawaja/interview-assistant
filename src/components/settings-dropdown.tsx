import { IconChevronDown } from '@tabler/icons-react';
import { buttonVariants } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';

export const FIELD = 'h-10 rounded-3xl border border-input bg-muted px-4 md:h-9 focus-visible:ring-1';

/** A slimmer field, for dialogs. */
export const FIELD_SM =
    'h-8 rounded-3xl border border-input bg-muted px-3 text-xs md:h-8 md:text-xs focus-visible:ring-1';

export function SettingsDropdown({
    id,
    value,
    options,
    onChange,
    disabled,
    placeholder,
    className = FIELD,
    ariaLabel,
}: {
    id: string;
    value: string;
    options: readonly { value: string; label: string }[];
    onChange: (value: string) => void;
    disabled?: boolean;
    /** Shown while nothing is chosen. */
    placeholder?: string;
    /** The look of the closed field. */
    className?: string;
    ariaLabel?: string;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                id={id}
                disabled={disabled}
                aria-label={ariaLabel}
                className={buttonVariants({ variant: 'outline', className: `w-full justify-between ${className}` })}
            >
                {options.find((o) => o.value === value)?.label ?? placeholder}
                <IconChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            {/* Always opens below, never flipped above the field. */}
            <DropdownMenuContent
                side="bottom"
                align="end"
                avoidCollisions={false}
                className="w-56 overflow-hidden"
            >
                {/* Long lists scroll, and never reach past the bottom of the window. */}
                <ScrollArea
                    type="always"
                    viewportClassName="max-h-[min(13rem,calc(var(--radix-dropdown-menu-content-available-height)-1rem))]"
                >
                    <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
                        {options.map((o) => (
                            <DropdownMenuRadioItem key={o.value} value={o.value}>
                                {o.label}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </ScrollArea>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
