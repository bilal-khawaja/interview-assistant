import { useEffect, useState, type CSSProperties } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
    IconBrandYoutube,
    IconChevronLeft,
    IconChevronRight,
    IconMicrophone,
} from '@tabler/icons-react';
import { JoinMeetingDialog } from '@/components/meetings/join-meeting-dialog';
import { MeetingList } from '@/components/meetings/meeting-list';
import { MeetingPeople } from '@/components/meetings/meeting-people';
import { MembersDialog } from '@/components/meetings/members-dialog';
import { StartMeetingDialog } from '@/components/meetings/start-meeting-dialog';
import { StatusChip } from '@/components/meetings/status-chip';
import { TranscriptView } from '@/components/meetings/transcript-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useChatTabsStore } from '@/lib/chat-tabs-store';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { Spinner } from '@/components/ui/spinner';
import { AppSidebar, AppSidebarInset } from '@/layout/sidebar';
import { OpenChatMenu } from '@/components/meetings/open-chat-menu';
import { startMeetingChat } from '@/lib/meeting-chat-actions';
import { inviteInbox, usePendingInvite } from '@/lib/invite-inbox';
import { transcriptStore, useMeetings } from '@/lib/transcript-client';

export const Route = createFileRoute('/meetings')({
    component: MeetingsPage,
});

function MicMeter({ level }: { level: number }) {
    return (
        <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground" data-testid="mic-meter">
            <IconMicrophone className="size-4" />
            <span className="h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                <span
                    className="block h-full rounded-full bg-primary transition-[width] duration-100"
                    style={{ width: `${Math.round(level * 100)}%` }}
                />
            </span>
            Listening
        </div>
    );
}

/**
 * Once a meeting goes live the sidebar is hidden and an arrow opens or closes it, so the transcript has
 * the room. Ending the meeting does not bring the sidebar back: only the arrow does. Until a meeting has
 * been live on this page it behaves as everywhere else.
 */
function SidebarToggle({ live }: { live: boolean }) {
    const { open, setOpen, isMobile } = useSidebar();
    const [meetingSeen, setMeetingSeen] = useState(live);
    useEffect(() => {
        if (!live) return;
        setMeetingSeen(true);
        setOpen(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [live]);

    if (!meetingSeen) return <SidebarTrigger />;
    const Arrow = open && !isMobile ? IconChevronLeft : IconChevronRight;
    return (
        <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={open ? 'Hide sidebar' : 'Show sidebar'}
            title={open ? 'Hide sidebar' : 'Show sidebar'}
            onClick={() => setOpen(!open)}
        >
            <Arrow className="size-4" />
        </Button>
    );
}

function MeetingsPage() {
    const state = useMeetings();
    const [startOpen, setStartOpen] = useState(false);
    const [endOpen, setEndOpen] = useState(false);
    const [joinOpen, setJoinOpen] = useState(false);
    const [joinLink, setJoinLink] = useState('');
    // A meeting link that opened the app is offered here, never joined on its own: joining
    // shares the microphone, which the person should agree to first.
    const pendingInvite = usePendingInvite();
    useEffect(() => {
        if (!pendingInvite) return;
        setJoinLink(pendingInvite);
        setJoinOpen(true);
        inviteInbox.clear();
    }, [pendingInvite]);
    const [membersOpen, setMembersOpen] = useState(false);
    const [leaveOpen, setLeaveOpen] = useState(false);
    const [chatStarting, setChatStarting] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);
    const navigate = useNavigate();
    const { meeting, runningHere, speakingHere } = state;
    // Which page the tab bar is on. A meeting going live or being joined brings the Meeting page forward.
    const [view, setView] = useState<'meeting' | 'history'>('meeting');
    const [openChatMenu, setOpenChatMenu] = useState(false);
    const chatTabs = useChatTabsStore((s) => s.tabs);
    useEffect(() => {
        if (runningHere || speakingHere) setView('meeting');
    }, [runningHere, speakingHere]);
    const isOwner = meeting?.role === 'owner';
    const isParticipant = meeting?.role === 'participant';
    const live = meeting?.status === 'live';
    // New Chat and Add Member appear once a meeting is going; Open Chat once it has a chat, and on History
    // when no meeting is running, to reach the chats of a past one.
    const canChat = isOwner && live;
    const canInvite = !!meeting && (isParticipant || (isOwner && meeting.status !== 'ended'));
    const hasChat = !!meeting && chatTabs.some((t) => t.type === 'meeting' && t.meetingId === meeting.id);
    const showOpenChat = isOwner && hasChat && view !== 'history';

    const startChat = async () => {
        if (!meeting || chatStarting) return;
        setChatStarting(true);
        setChatError(null);
        const error = await startMeetingChat(meeting);
        setChatStarting(false);
        if (error) setChatError(error);
        else void navigate({ to: '/ai' });
    };

    const trouble =
        state.status === 'degraded' || state.status === 'reconnecting' ? (state.detail ?? 'Connection problem') : null;
    const SourceIcon = meeting?.source === 'youtube' ? IconBrandYoutube : IconMicrophone;

    const tabBar = (
            <Tabs
                value={view}
                onValueChange={(value) => {
                    if (value === 'history' || value === 'meeting') setView(value as 'meeting' | 'history');
                }}
            >
                <TabsList className="group-data-horizontal/tabs:h-7 p-0.5">
                    <TabsTrigger value="history" className="px-2.5 text-xs">
                        History
                    </TabsTrigger>
                    {canChat && (
                        <TabsTrigger
                            value="new-chat"
                            className="px-2.5 text-xs"
                            disabled={chatStarting}
                            onClick={() => void startChat()}
                        >
                            {chatStarting && <Spinner className="size-3.5" />}
                            New Chat
                        </TabsTrigger>
                    )}
                    <TabsTrigger
                        value="meeting"
                        className="px-2.5 text-xs"
                        onClick={() => {
                            // Back to the page with Join and Start, unless a meeting is running.
                            if (!runningHere && !speakingHere) void transcriptStore.closeMeeting();
                            setView('meeting');
                        }}
                    >
                        Meeting
                    </TabsTrigger>
                    {canInvite && (
                        <TabsTrigger value="add-member" className="px-2.5 text-xs" onClick={() => setMembersOpen(true)}>
                            Add Member
                        </TabsTrigger>
                    )}
                    {showOpenChat && (
                        // The menu hangs from an invisible trigger inside this wrapper.
                        <span className="relative inline-flex h-full flex-1">
                            <TabsTrigger value="open-chat" className="px-2.5 text-xs" onClick={() => setOpenChatMenu(true)}>
                                Open Chat
                            </TabsTrigger>
                            <OpenChatMenu
                                meeting={isOwner ? meeting : null}
                                open={openChatMenu}
                                onOpenChange={setOpenChatMenu}
                            />
                        </span>
                    )}
                </TabsList>
            </Tabs>
    );

    return (
        <SidebarProvider style={{ '--sidebar-width': '18rem' } as CSSProperties}>
            <AppSidebar />
            <AppSidebarInset className="relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden bg-background">
                {/* The root layout lays a window-drag strip over the top 2rem; without no-drag the
                    upper part of these buttons would drag the window instead of being clickable. */}
                <div
                    className="flex shrink-0 items-center gap-2 border-b px-2 py-2"
                    style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
                >
                    <SidebarToggle live={runningHere} />
                </div>

                {chatError && (
                    <Alert key={chatError} variant="destructive" className="m-3 w-auto" onDismiss={() => setChatError(null)}>
                        <AlertDescription>Could not start a chat: {chatError}</AlertDescription>
                    </Alert>
                )}

                {state.backend === 'down' && (
                    <Alert variant="destructive" className="m-3 w-auto">
                        <AlertDescription className="flex flex-wrap items-center gap-2">
                            <span>
                                Cannot reach the transcript backend{state.backendError ? `: ${state.backendError}` : ''}.
                            </span>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    void transcriptStore.checkBackend().then(() => transcriptStore.refreshMeetings());
                                }}
                            >
                                Retry
                            </Button>
                            <Link to="/settings/customization/backend" className="text-sm underline">
                                Change address
                            </Link>
                        </AlertDescription>
                    </Alert>
                )}

                <div className="flex min-h-0 flex-1 flex-col">
                    {/* The tabs stay in this one place on every page. */}
                    <div className="flex shrink-0 justify-center pt-4 pb-10">{tabBar}</div>
                    {/* Only this part fades when the page changes, so the tab highlight can slide on its own. */}
                    <div
                        key={`${view}-${meeting ? 'open' : 'none'}`}
                        className="flex min-h-0 flex-1 animate-in flex-col fade-in-0 slide-in-from-bottom-1 duration-300"
                    >
                    {view === 'history' && (
                        <div className="flex min-h-0 flex-1 flex-col py-3">
                            <MeetingList state={state} onOpen={() => setView('meeting')} />
                        </div>
                    )}

                    {view === 'meeting' && (
                    <section className="flex min-h-0 min-w-0 flex-col">
                        {meeting ? (
                            <>
                                <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3">
                                    {meeting.source && <SourceIcon className="size-4 shrink-0 text-muted-foreground" />}
                                    <h2 className="min-w-0 truncate text-sm font-semibold" title={meeting.title || undefined}>{meeting.title || 'Untitled meeting'}</h2>
                                    <StatusChip meeting={meeting} status={state.status} />
                                    {isParticipant && (
                                        <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                                            Participant
                                        </span>
                                    )}
                                    {state.micActive && <MicMeter level={state.micLevel} />}
                                    <span className="ml-auto shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                                        {new Date(meeting.startedAt ?? meeting.createdAt).toLocaleString()}
                                    </span>
                                </div>

                                <MeetingPeople
                                    key={meeting.id}
                                    meeting={meeting}
                                    actions={
                                        isParticipant || runningHere ? (
                                            <>
                                                {isParticipant && (
                                                    <Button
                                                        variant="outline"
                                                        className="!h-6 !min-h-0 !px-2.5 text-xs"
                                                        disabled={state.ending}
                                                        onClick={() => setLeaveOpen(true)}
                                                    >
                                                        {state.ending && <Spinner className="mr-1.5 size-3" />}
                                                        Leave
                                                    </Button>
                                                )}
                                                {runningHere && (
                                                    <Button
                                                        variant="destructive"
                                                        className="!h-6 !min-h-0 !bg-red-600 !px-2.5 text-xs !text-white hover:!bg-red-700"
                                                        disabled={state.ending}
                                                        onClick={() => setEndOpen(true)}
                                                    >
                                                        {state.ending && <Spinner className="mr-1.5 size-3" />}
                                                        {state.ending ? 'Ending…' : 'End meeting'}
                                                    </Button>
                                                )}
                                            </>
                                        ) : undefined
                                    }
                                />

                                {trouble && (
                                    <Alert className="mx-4 mt-3 w-auto">
                                        <AlertDescription>
                                            {state.status === 'degraded'
                                                ? `The server is catching up, so new lines may be late (${trouble}).`
                                                : `Connection lost, retrying (${trouble}). Nothing is lost: the transcript resumes where it stopped.`}
                                        </AlertDescription>
                                    </Alert>
                                )}
                                {state.error && (
                                    <Alert
                                        key={state.error}
                                        variant="destructive"
                                        className="mx-4 mt-3 w-auto"
                                        onDismiss={() => transcriptStore.clearError()}
                                    >
                                        <AlertDescription>{state.error}</AlertDescription>
                                    </Alert>
                                )}

                                <TranscriptView
                                    segments={state.segments}
                                    interims={state.interims}
                                    emptyHint={
                                        meeting.status === 'ended'
                                            ? 'This meeting has no transcript.'
                                            : 'Listening… the transcript appears here a few seconds after someone speaks.'
                                    }
                                />
                            </>
                        ) : null}
                    </section>
                    )}
                    </div>
                </div>

                {/* Centred on the window itself, not on the space under the tabs. */}
                {view === 'meeting' && !meeting && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <div className="pointer-events-auto flex flex-col items-center justify-center gap-3 p-6 text-center">
                                <IconMicrophone className="size-10 text-muted-foreground" />
                                <h2 className="text-lg font-semibold">No meeting open</h2>
                                <p className="max-w-sm text-sm text-muted-foreground">
                                    Start a meeting to see its live transcript, or pick a past one from History. Once a
                                    meeting is open, use Add Member to get a link for others to join.
                                </p>
                                {state.error && (
                                    <Alert key={state.error} variant="destructive" className="max-w-sm" onDismiss={() => transcriptStore.clearError()}>
                                        <AlertDescription>{state.error}</AlertDescription>
                                    </Alert>
                                )}
                                <div className="flex gap-2">
                                    <Button variant="outline" disabled={state.joining} onClick={() => setJoinOpen(true)}>
                                        Join meeting
                                    </Button>
                                    <Button disabled={state.starting || state.joining} onClick={() => setStartOpen(true)}>
                                        Start meeting
                                    </Button>
                                </div>
                            </div>
                    </div>
                )}

                <StartMeetingDialog open={startOpen} onOpenChange={setStartOpen} state={state} />
                <JoinMeetingDialog open={joinOpen} onOpenChange={setJoinOpen} state={state} initialLink={joinLink} />
                {meeting && (
                    <MembersDialog
                        key={meeting.id}
                        open={membersOpen}
                        onOpenChange={setMembersOpen}
                        meeting={meeting}
                        canManage={isOwner}
                    />
                )}

                <Dialog open={leaveOpen} onOpenChange={setLeaveOpen}>
                    <DialogContent className="max-w-sm">
                        <DialogHeader>
                            <DialogTitle>Leave this meeting?</DialogTitle>
                            <DialogDescription>
                                {meeting?.status === 'ended'
                                    ? 'It disappears from your list. What you said stays in its transcript.'
                                    : 'Your microphone stops and you stop receiving the transcript. What you already said stays in it. You need a new link, or the same one if it still works, to come back.'}
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setLeaveOpen(false)}>
                                Stay
                            </Button>
                            <Button
                                variant="destructive"
                                className="text-white"
                                onClick={() => {
                                    setLeaveOpen(false);
                                    void transcriptStore.leaveMeeting();
                                }}
                            >
                                Leave meeting
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>

                <Dialog open={endOpen} onOpenChange={setEndOpen}>
                    <DialogContent className="max-w-sm">
                        <DialogHeader>
                            <DialogTitle>End this meeting?</DialogTitle>
                            <DialogDescription>
                                Transcription stops and the meeting cannot be resumed. The transcript so far is kept.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setEndOpen(false)}>
                                Keep going
                            </Button>
                            <Button
                                variant="destructive"
                                className="!bg-red-600 !text-white hover:!bg-red-700"
                                onClick={() => {
                                    setEndOpen(false);
                                    void transcriptStore.endMeeting();
                                }}
                            >
                                End
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </AppSidebarInset>
        </SidebarProvider>
    );
}
