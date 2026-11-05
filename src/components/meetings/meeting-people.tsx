import { useEffect, useState } from 'react';
import { IconUsers } from '@tabler/icons-react';
import { meetingAccess } from '@/lib/meeting-access-client';
import type { Meeting, MeetingMember } from '@/types/transcript';

const REFRESH_MS = 5_000;

/**
 * Who is in the open meeting, shown on the meeting screen itself so the host sees people as
 * they arrive without opening a dialog. Everyone in the meeting, host included, can read it.
 */
export function MeetingPeople({ meeting }: { meeting: Meeting }) {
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

    if (members.length === 0) return null;
    return (
        <div
            className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-4 py-2 text-xs"
            data-testid="meeting-people"
        >
            <IconUsers className="size-3.5 text-muted-foreground" />
            <span className="mr-1 text-muted-foreground">{members.length === 1 ? '1 person' : `${members.length} people`}</span>
            {members.map((member) => (
                <span key={member.userId} className="rounded-full bg-muted px-2 py-0.5 font-medium" title={member.email}>
                    {member.name}
                    {member.role === 'owner' && <span className="ml-1 font-normal text-muted-foreground">Host</span>}
                </span>
            ))}
        </div>
    );
}
