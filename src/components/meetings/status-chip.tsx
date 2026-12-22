import { Chip } from '@heroui/react';
import { cn } from '@/lib/utils';
import type { Meeting, StreamStatus } from '@/types/transcript';

type Tone = 'good' | 'warn' | 'bad' | 'idle';

function describe(meeting: Meeting, status: StreamStatus | null): { label: string; tone: Tone; pulse?: boolean } {
    if (status === 'ended' || (meeting.status === 'ended' && status === 'live')) {
        return { label: meeting.status === 'ended' && status === 'live' ? 'Ended · loaded' : 'Ended', tone: 'idle' };
    }
    switch (status) {
        case 'live':
            return { label: 'Live', tone: 'good', pulse: true };
        case 'degraded':
            return { label: 'Server catching up', tone: 'warn' };
        case 'reconnecting':
            return { label: 'Reconnecting…', tone: 'warn' };
        case 'removed':
            return { label: 'Removed', tone: 'bad' };
        case 'connecting':
        case null:
            return { label: 'Connecting…', tone: 'idle' };
    }
}

const TONES: Record<Tone, string> = {
    good: 'bg-success-soft text-success-soft-foreground',
    warn: 'bg-warning-soft text-warning-soft-foreground',
    bad: 'bg-danger-soft text-danger-soft-foreground',
    idle: 'bg-default-soft text-default-soft-foreground',
};

const DOTS: Record<Tone, string> = {
    good: 'bg-success-soft-foreground',
    warn: 'bg-warning-soft-foreground',
    bad: 'bg-danger-soft-foreground',
    idle: 'bg-default-soft-foreground',
};

export function StatusChip({ meeting, status }: { meeting: Meeting; status: StreamStatus | null }) {
    const { label, tone: described, pulse } = describe(meeting, status);
    // A meeting that has ended reads red, one still going reads green.
    const tone: Tone = label.startsWith('Ended') ? 'warn' : described;
    return (
        <Chip className={cn('gap-1.5 rounded-full px-3 whitespace-nowrap', TONES[tone])} data-testid="status-chip">
            {pulse && <span className={cn('size-1.5 animate-pulse rounded-full', DOTS[tone])} />}
            {label}
        </Chip>
    );
}
