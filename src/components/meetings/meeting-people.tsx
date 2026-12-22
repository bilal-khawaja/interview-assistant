import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { meetingAccess } from '@/lib/meeting-access-client';
import type { Meeting, MeetingMember } from '@/types/transcript';

const REFRESH_MS = 5_000;

/**
 * Who is in the open meeting, shown on the meeting screen itself so the host sees people as
 * they arrive without opening a dialog. Everyone in the meeting, host included, can read it.
 */
export function MeetingPeople({ meeting, actions }: { meeting: Meeting; actions?: ReactNode }) {
    const [members, setMembers] = useState<MeetingMember[]>([]);
    const live = meeting.status !== 'ended';

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            const result = await meetingAccess.listMembers(meeting.id);
            if (!cancelled && result.error === undefined) setMembers(result.members);
        };
        void load();
        if (!live) return () => void (cancelled = true);
        const timer = setInterval(() => void load(), REFRESH_MS);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [meeting.id, live]);

    if (members.length === 0 && !actions) return null;
    const host = members.find((member) => member.role === 'owner');
    const others = members.filter((member) => member !== host);
    return (
        <div
            className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b px-4 py-2 text-xs"
            data-testid="meeting-people"
        >
            {members.length > 0 && (
            <Group label="Members">
                <PersonBadge className={BLUE}>{members.length === 1 ? 'Single' : 'Multiple'}</PersonBadge>
            </Group>
            )}
            {host && (
                <Group label="Host">
                    <PersonBadge className={YELLOW} title={host.email}>
                        {host.name}
                    </PersonBadge>
                </Group>
            )}
            {members.length > 0 && (
            <Group label="Others">
                {others.length === 0 ? (
                    <PersonBadge className={GREY}>None</PersonBadge>
                ) : (
                    others.map((member) => (
                        <PersonBadge key={member.userId} className={colourFor(member.userId)} title={member.email}>
                            {member.name}
                        </PersonBadge>
                    ))
                )}
            </Group>
            )}
            {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </div>
    );
}

// Written out in full so Tailwind sees every class.
const BLUE = 'border-transparent bg-blue-50 text-blue-700 hover:bg-blue-50 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-950';
export const YELLOW = 'border-transparent bg-yellow-50 text-yellow-700 hover:bg-yellow-50 dark:bg-yellow-950 dark:text-yellow-300 dark:hover:bg-yellow-950';
const GREY = 'border-transparent bg-slate-900 text-slate-100 hover:bg-slate-900';
const OTHERS = [
    'border-transparent bg-green-50 text-green-700 hover:bg-green-50 dark:bg-green-950 dark:text-green-300 dark:hover:bg-green-950',
    'border-transparent bg-purple-50 text-purple-700 hover:bg-purple-50 dark:bg-purple-950 dark:text-purple-300 dark:hover:bg-purple-950',
    'border-transparent bg-sky-50 text-sky-700 hover:bg-sky-50 dark:bg-sky-950 dark:text-sky-300 dark:hover:bg-sky-950',
    'border-transparent bg-red-50 text-red-700 hover:bg-red-50 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-950',
    'border-transparent bg-pink-50 text-pink-700 hover:bg-pink-50 dark:bg-pink-950 dark:text-pink-300 dark:hover:bg-pink-950',
    'border-transparent bg-orange-50 text-orange-700 hover:bg-orange-50 dark:bg-orange-950 dark:text-orange-300 dark:hover:bg-orange-950',
];

/** A colour that looks random but stays the same for a person, so it does not change every refresh. */
function colourFor(userId: string): string {
    let hash = 0;
    for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return OTHERS[hash % OTHERS.length];
}

function Group({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-muted-foreground">{label}:</span>
            {children}
        </div>
    );
}

function PersonBadge({ className, ...props }: ComponentProps<typeof Badge>) {
    return <Badge className={cn('font-medium', className)} {...props} />;
}
