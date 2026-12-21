import { IconRefresh } from '@tabler/icons-react';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type CSSProperties } from 'react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { meetingChatStore } from '@/lib/meeting-chat-client';
import { openChatIds, openExistingChat } from '@/lib/meeting-chat-actions';
import { formatChatTime, openableChats, type OpenableChat } from '@/lib/meeting-chat-labels';
import type { Meeting } from '@/types/transcript';

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; chats: OpenableChat[] };

/**
 * Lists the chats the meeting already has on the backend (including ones made on another
 * device) and opens the chosen one as a tab in /ai.
 */
export function OpenChatMenu({
    meeting,
    open,
    onOpenChange,
}: {
    /** The meeting whose chats are listed; null while none is picked. */
    meeting: Meeting | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const navigate = useNavigate();
    const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

    useEffect(() => {
        if (open && meeting) void load(meeting);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, meeting?.id]);

    const load = async (meeting: Meeting) => {
        setLoaded({ status: 'loading' });
        const result = await meetingChatStore.listChats(meeting.id);
        if (result.error !== undefined) {
            setLoaded({ status: 'error', message: result.error });
            return;
        }
        setLoaded({ status: 'ready', chats: openableChats(result.chats, meeting, openChatIds()) });
    };

    return (
        <DropdownMenu open={open} onOpenChange={onOpenChange}>
            {/* Invisible: it only marks where the menu hangs, under the "Open Chat" tab it sits in. */}
            <DropdownMenuTrigger aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0 opacity-0" />
            <DropdownMenuContent align="start" className="w-72" style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}>
                <DropdownMenuLabel className="flex items-center justify-between text-xs">
                    Chats on this meeting
                    <button
                        type="button"
                        aria-label="Reload chats"
                        className="text-muted-foreground hover:text-foreground"
                        onClick={(event) => {
                            event.preventDefault();
                            if (meeting) void load(meeting);
                        }}
                    >
                        <IconRefresh className="size-3.5" />
                    </button>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {!meeting && (
                    <div className="px-2 py-2 text-sm text-muted-foreground">Pick one of your meetings in History first.</div>
                )}
                {meeting && loaded.status === 'loading' && (
                    <div className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground">
                        <Spinner className="size-4" />
                        Loading…
                    </div>
                )}
                {meeting && loaded.status === 'error' && (
                    <div className="px-2 py-2 text-sm text-destructive">Could not load chats: {loaded.message}</div>
                )}
                {meeting && loaded.status === 'ready' && loaded.chats.length === 0 && (
                    <div className="px-2 py-2 text-sm text-muted-foreground">No chats on this meeting yet.</div>
                )}
                {meeting && loaded.status === 'ready' &&
                    loaded.chats.map(({ chat, label, open }) => (
                        <DropdownMenuItem
                            key={chat.id}
                            onClick={() => {
                                openExistingChat(meeting, chat);
                                void navigate({ to: '/ai' });
                            }}
                        >
                            <span className="min-w-0 flex-1">
                                <span className="block truncate">{label}</span>
                                <span className="block text-xs text-muted-foreground">{formatChatTime(chat.createdAt)}</span>
                            </span>
                            {open && <span className="shrink-0 text-xs text-muted-foreground">open</span>}
                        </DropdownMenuItem>
                    ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
