import { useState, type ComponentProps } from 'react';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function SecretInput({ className, ...props }: Omit<ComponentProps<typeof Input>, 'type'>) {
    const [visible, setVisible] = useState(false);

    return (
        <div className="relative">
            <Input type={visible ? 'text' : 'password'} autoComplete="off" className={cn('pr-10', className)} {...props} />
            <button
                type="button"
                className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-3xl text-muted-foreground hover:text-foreground focus-visible:outline-2"
                aria-label={visible ? 'Hide value' : 'Show value'}
                onClick={() => setVisible((v) => !v)}
            >
                {visible ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
            </button>
        </div>
    );
}
