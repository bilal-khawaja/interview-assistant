import { IconMicrophone, IconBrandYoutube } from '@tabler/icons-react';
import { useEffect } from 'react';
import { Chip } from '@heroui/react';
import { Link } from '@tanstack/react-router';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { transcriptStore } from '@/lib/transcript-client';
import type { MeetingsState } from '@/lib/transcript-store';
import { cn } from '@/lib/utils';
import type { Meeting } from '@/types/transcript';

function when(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function MeetingRow({
    meeting,
    disabled,
    onOpen,
}: {
    meeting: Meeting;
    disabled: boolean;
    onOpen?: () => void;
}) {
    const SourceIcon = meeting.source === 'youtube' ? IconBrandYoutube : IconMicrophone;
    const open = () => {
        if (disabled) return;
        void transcriptStore.openMeeting(meeting.id);
        onOpen?.();
    };
    return (
        <TableRow
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled}
            className={cn(disabled ? 'cursor-not-allowed opacity-50 hover:bg-transparent' : 'cursor-pointer')}
            onClick={open}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open();
                }
            }}
        >
            <TableCell className="font-medium">
                <span className="flex items-center gap-2">
                    {meeting.source && <SourceIcon className="size-4 shrink-0 text-muted-foreground" />}
                    <span className="truncate">{meeting.title || 'Untitled meeting'}</span>
                </span>
            </TableCell>
            <TableCell>
                {meeting.status === 'live' ? (
                    <Chip className="gap-1.5 rounded-full bg-success-soft px-3 text-success-soft-foreground">
                        <span className="size-1.5 animate-pulse rounded-full bg-success-soft-foreground" />
                        Live
                    </Chip>
                ) : (
                    <Chip className="rounded-full bg-warning-soft px-3 text-warning-soft-foreground">Ended</Chip>
                )}
            </TableCell>
            <TableCell className="text-muted-foreground">{meeting.role === 'participant' ? 'Participant' : 'Host'}</TableCell>
            <TableCell className="text-muted-foreground">{when(meeting.startedAt ?? meeting.createdAt)}</TableCell>
        </TableRow>
    );
}

export function MeetingList({ state, onOpen }: { state: MeetingsState; onOpen?: () => void }) {
    const { meetings, listLoading, listError, runningHere, speakingHere, meeting } = state;
    const locked = runningHere || speakingHere;
    // The list is current whenever it is opened, with no refresh button to press.
    useEffect(() => {
        void transcriptStore.refreshMeetings();
    }, []);
    return (
        <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-col px-6">
            <h2 className="pb-4 text-left text-2xl font-bold tracking-tight">Recent meetings</h2>
            {locked && (
                <p className="pb-2 text-center text-xs text-muted-foreground">
                    {runningHere ? 'End the live meeting to open another one.' : 'Leave the meeting to open another one.'}
                </p>
            )}
            {listError && (
                <Alert variant="destructive" className="mb-2 w-auto">
                    <AlertDescription className="space-y-1 text-xs">
                        <div>{listError}</div>
                        <div>
                            Is the backend running? Check its address in{' '}
                            <Link to="/settings/customization/backend" className="underline">
                                settings
                            </Link>
                            .
                        </div>
                    </AlertDescription>
                </Alert>
            )}
            {!listLoading && !listError && meetings.length === 0 && (
                <p className="py-4 text-center text-sm text-muted-foreground">No meetings yet. Start one to see it here.</p>
            )}
            {meetings.length > 0 && (
                <ScrollArea className="min-h-0 flex-1" viewportClassName="[&>div]:!block">
                    <Table className="table-fixed">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Meeting</TableHead>
                                <TableHead className="w-28">Status</TableHead>
                                <TableHead className="w-32">Role</TableHead>
                                <TableHead className="w-44">Started</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {meetings.map((m) => (
                                <MeetingRow
                                    key={m.id}
                                    meeting={m}
                                    disabled={locked && meeting?.id !== m.id}
                                    onOpen={onOpen}
                                />
                            ))}
                        </TableBody>
                    </Table>
                </ScrollArea>
            )}
        </div>
    );
}
