import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { tipcClient, tipcInvoker, rendererHandlers } from '@/lib/tipc-client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { AppSidebar, AppSidebarInset } from '@/layout/sidebar';
import { useStreamSetting } from '@/lib/use-stream-setting';
import { useWebSearchSetting } from '@/lib/use-web-search-setting';
import { useReasoningSetting } from '@/lib/use-reasoning-setting';
import { MODELS } from '@/lib/models';
import { useChatTabsStore } from '@/lib/chat-tabs-store';
import { startMeetingChat } from '@/lib/meeting-chat-actions';
import { meetingChatStore } from '@/lib/meeting-chat-client';
import { useMeetings } from '@/lib/transcript-client';
import { MeetingChatPane } from '@/components/meetings/meeting-chat-pane';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { BrowserFindBar } from '@/components/browser-find-bar';
import { ChatDock, useDockHeight } from '@/components/chat-dock';
import { ChatFindBar } from '@/components/chat-find-bar';
import { PromptInputBox } from '@/components/ui/ai-prompt-box';
import {
    ChainOfThought,
    ChainOfThoughtContent,
    ChainOfThoughtStep,

} from '@/components/ai-elements/chain-of-thought';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { Globe, BrainCog, Plus, MoreVertical } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ReasoningEffort } from '@/ai/ports/chat.port';

export const Route = createFileRoute('/ai')({
    component: AiChat,
});

const REASONING_EFFORTS: readonly ReasoningEffort[] = ['minimal', 'low', 'medium', 'high'];

function ChatHeader() {
    const createBrowserTab = useChatTabsStore((s) => s.createBrowserTab);
    const { meeting } = useMeetings();
    const [meetingChatError, setMeetingChatError] = useState<string | null>(null);
    const liveMeeting = meeting?.status === 'live' ? meeting : null;

    return (
        <>
        <div
            className="flex items-center gap-1 border-b border-border px-2 py-1"
            style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
            <SidebarTrigger className="-ml-1 size-9" />
            <div className="ml-auto">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button
                            type="button"
                            aria-label="More options"
                            className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50"
                        >
                            <MoreVertical className="h-4 w-4" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}>
                        <DropdownMenuItem onClick={() => createBrowserTab()}>
                            Open Browser
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={!liveMeeting}
                            onClick={() => {
                                if (!liveMeeting) return;
                                setMeetingChatError(null);
                                void startMeetingChat(liveMeeting).then(setMeetingChatError);
                            }}
                        >
                            {liveMeeting ? 'New meeting chat' : 'New meeting chat (no live meeting)'}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
        {meetingChatError && (
            <Alert key={meetingChatError} variant="destructive" className="m-2 w-auto" onDismiss={() => setMeetingChatError(null)}>
                <AlertDescription>Could not start a meeting chat: {meetingChatError}</AlertDescription>
            </Alert>
        )}
        </>
    );
}

function BrowserTab({ url }: { url: string }) {
    const webviewRef = useRef<Electron.WebviewTag | null>(null);

    return (
        <div className="relative min-h-0 flex-1">
            <webview
                ref={webviewRef}
                src={url}
                style={{ display: 'flex', width: '100%', height: '100%' }}
            />
            <BrowserFindBar webviewRef={webviewRef} />
        </div>
    );
}

function ChatPane({ tabId }: { tabId: string }) {
    const messagesRef = useRef<HTMLDivElement>(null);
    const [dockRef, dockHeight] = useDockHeight();
    const tabs = useChatTabsStore((s) => s.tabs);
    const createTab = useChatTabsStore((s) => s.createTab);
    const setActiveTabId = useChatTabsStore((s) => s.setActiveTabId);
    const appendUserMessage = useChatTabsStore((s) => s.appendUserMessage);
    const appendStreamChunk = useChatTabsStore((s) => s.appendStreamChunk);
    const finalizeStream = useChatTabsStore((s) => s.finalizeStream);
    const setNonStreamResult = useChatTabsStore((s) => s.setNonStreamResult);
    const setError = useChatTabsStore((s) => s.setError);
    const setStreaming = useChatTabsStore((s) => s.setStreaming);
    const updateTabTitle = useChatTabsStore((s) => s.updateTabTitle);

    const [model, setModel] = useState<string>(MODELS[0].value);
    const [stream] = useStreamSetting();
    const [webSearch, setWebSearch] = useWebSearchSetting();
    const [reasoning, setReasoning] = useReasoningSetting();
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
    const [activeThought, setActiveThought] = useState<{ webSearch: boolean; reasoning: boolean } | null>(null);

    const chatMutation = tipcClient.ai.chat.useMutation();
    const selectedModel = MODELS.find((m) => m.value === model) ?? MODELS[0];

    const tab = tabs.find((t) => t.id === tabId);

    const readFileAsBase64 = (file: File): Promise<string> =>
        new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const result = reader.result as string;
                resolve(result.split(',')[1] ?? '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });

    const handleSend = async (prompt: string, files?: File[]) => {
        if (!prompt && !files?.length) return;

        let id = tabId;
        if (!id) {
            id = createTab(model);
            setActiveTabId(id);
        }
        const currentTab = useChatTabsStore.getState().tabs.find((t) => t.id === id);
        const isFirstMessage = !currentTab || currentTab.messages.length === 0;

        appendUserMessage(id, prompt);
        setStreaming(id, true);

        if (isFirstMessage) {
            tipcInvoker.ai.titleChat({ prompt }).then((res) => {
                if (res?.title) updateTabTitle(id!, res.title);
            });
        }

        const requestId = crypto.randomUUID();
        const useWebSearch = webSearch && selectedModel.webSearch;
        const useReasoning = reasoning && selectedModel.reasoning;
        setActiveThought({ webSearch: useWebSearch, reasoning: useReasoning });
        const attachments = files?.length
            ? await Promise.all(
                  files.map(async (file) => ({
                      name: file.name,
                      mimeType: file.type,
                      data: await readFileAsBase64(file),
                  }))
              )
            : undefined;

        if (stream) {
            let received = '';
            const offChunk = rendererHandlers.onAiChunk.listen((data) => {
                if (data.id !== requestId) return;
                received += data.delta;
                appendStreamChunk(id!, 'text', data.delta);
                setActiveThought(null);
            });
            const offReasoningChunk = rendererHandlers.onAiReasoningChunk.listen(() => {});
            const offDone = rendererHandlers.onAiDone.listen((data) => {
                if (data.id !== requestId) return;
                if (!received) setError(id!, 'Model returned no text (try disabling web search or switching models).');
                finalizeStream(id!);
                setActiveThought(null);
                cleanup();
            });
            const offError = rendererHandlers.onAiError.listen((data) => {
                if (data.id !== requestId) return;
                setError(id!, data.message);
                setActiveThought(null);
                cleanup();
            });
            const cleanup = () => {
                offChunk();
                offReasoningChunk();
                offDone();
                offError();
            };

            await chatMutation.mutateAsync({
                id: requestId,
                model,
                prompt,
                stream: true,
                webSearch: useWebSearch,
                reasoning: useReasoning,
                reasoningEffort,
                attachments,
            });
            return;
        }

        const result = await chatMutation.mutateAsync({
            id: requestId,
            model,
            prompt,
            stream: false,
            webSearch: useWebSearch,
            reasoning: useReasoning,
            reasoningEffort,
            attachments,
        });
        setActiveThought(null);
        if (result?.error) {
            setError(id, result.error);
        } else {
            setNonStreamResult(id, result?.text ?? '', result?.reasoning);
        }
    };

    if (!tab) return null;

    if (tab.type === 'browser') {
        return <BrowserTab url={tab.url ?? ''} />;
    }

    if (tab.type === 'meeting' && tab.meetingId && tab.chatId) {
        return <MeetingChatPane meetingId={tab.meetingId} chatId={tab.chatId} />;
    }

    const isEmpty = tab.messages.length === 0 && !tab.streamingText && !tab.error && !activeThought;

    return (
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            <ChatFindBar containerRef={messagesRef} />
            <ScrollArea className="mt-2 min-h-0 flex-1">
                <div ref={messagesRef} className="p-4 sm:p-6" style={{ paddingBottom: dockHeight }}>
                    {!isEmpty && (
                        <div className="mx-auto w-full max-w-2xl space-y-6">
                            {tab.messages.map((message, index) => (
                                <div key={index} className={message.role === 'user' ? 'text-right' : ''}>
                                    {message.role === 'user' ? (
                                        <span className="inline-block rounded-2xl bg-blue-600 px-4 py-2 text-sm text-white">
                                            {message.content}
                                        </span>
                                    ) : (
                                        <div className="text-sm leading-normal text-foreground break-words">
                                            <MarkdownRenderer content={message.content} />
                                        </div>
                                    )}
                                </div>
                            ))}

                            {activeThought && !tab.streamingText && (
                                <ChainOfThought defaultOpen>
                                    <ChainOfThoughtContent>
                                        {activeThought.webSearch ? (
                                            <ChainOfThoughtStep
                                                icon={Globe}
                                                label={<Shimmer>Searching the web...</Shimmer>}
                                                status="active"
                                            />
                                        ) : (
                                            <ChainOfThoughtStep
                                                icon={BrainCog}
                                                label={<Shimmer>Generating Response...</Shimmer>}
                                                status="active"
                                            />
                                        )}
                                    </ChainOfThoughtContent>
                                </ChainOfThought>
                            )}
                            {tab.error && (
                                <Alert key={tab.error} variant="destructive" onDismiss={() => setError(tab.id, null)}>
                                    <AlertDescription>{tab.error}</AlertDescription>
                                </Alert>
                            )}
                            {tab.streamingText && (
                                <div className="min-h-40 text-sm leading-normal text-foreground break-words">
                                    <MarkdownRenderer content={tab.streamingText} />
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </ScrollArea>

            {/* Over the whole pane, so the prompt box below does not push it off centre. */}
            {isEmpty && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <h1 className="cursor-default select-none text-3xl font-semibold tracking-tight text-foreground text-center [text-shadow:_0_0_10px_rgba(0,0,0,0.15)]">
                        What are we doing today?
                    </h1>
                </div>
            )}

            <ChatDock ref={dockRef}>
                <PromptInputBox
                    onSend={handleSend}
                    isLoading={tab.isStreaming}
                    placeholder="Ask something..."
                    models={MODELS.map((m) => ({ label: m.label, value: m.value }))}
                    model={model}
                    onModelChange={setModel}
                    webSearch={webSearch && selectedModel.webSearch}
                    onWebSearchChange={setWebSearch}
                    webSearchDisabled={!selectedModel.webSearch}
                    reasoning={reasoning && selectedModel.reasoning}
                    onReasoningChange={setReasoning}
                    reasoningDisabled={!selectedModel.reasoning}
                    reasoningEffort={reasoningEffort}
                    onReasoningEffortChange={(v) => setReasoningEffort(v as ReasoningEffort)}
                    reasoningEfforts={[...REASONING_EFFORTS]}
                />
            </ChatDock>
        </div>
    );
}

function AiChat() {
    const tabs = useChatTabsStore((s) => s.tabs);
    const activeTabId = useChatTabsStore((s) => s.activeTabId);
    const pinnedTabId = useChatTabsStore((s) => s.pinnedTabId);
    const createTab = useChatTabsStore((s) => s.createTab);

    const [model] = useState<string>(MODELS[0].value);
    const [hasHydrated, setHasHydrated] = useState(() => useChatTabsStore.persist.hasHydrated());

    useEffect(() => {
        if (hasHydrated) return;
        return useChatTabsStore.persist.onFinishHydration(() => setHasHydrated(true));
    }, [hasHydrated]);

    useEffect(() => {
        if (!hasHydrated) return;
        if (tabs.length === 0) createTab(model);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasHydrated]);

    // Meeting chats saved with the tabs are followed again once the tabs are back. The store
    // outlives this page, so a chat already open (navigating back here) is left alone.
    useEffect(() => {
        if (!hasHydrated) return;
        for (const tab of tabs) {
            if (tab.type !== 'meeting' || !tab.meetingId || !tab.chatId) continue;
            if (!meetingChatStore.getState().chats[tab.chatId]) void meetingChatStore.open(tab.meetingId, tab.chatId);
        }
    }, [hasHydrated, tabs]);

    const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
    const pinnedTab = pinnedTabId && pinnedTabId !== activeTab?.id ? tabs.find((t) => t.id === pinnedTabId) : null;

    return (
        <SidebarProvider style={{ '--sidebar-width': '18rem' } as CSSProperties}>
            <AppSidebar />
            <AppSidebarInset className="min-w-0 overflow-hidden">
                <div className="flex h-screen flex-col overflow-hidden bg-background">
                    <ChatHeader />
                    {!activeTab ? (
                        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
                            <p className="text-sm">No chats</p>
                            <button
                                type="button"
                                onClick={() => createTab(model)}
                                className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-muted/50"
                            >
                                <Plus className="h-4 w-4" />
                                New chat
                            </button>
                        </div>
                    ) : pinnedTab ? (
                        <ResizablePanelGroup direction="horizontal" className="min-h-0 flex-1">
                            <ResizablePanel defaultSize={50} minSize={25}>
                                <ChatPane tabId={activeTab.id} />
                            </ResizablePanel>
                            <ResizableHandle withHandle />
                            <ResizablePanel defaultSize={50} minSize={25}>
                                <ChatPane tabId={pinnedTab.id} />
                            </ResizablePanel>
                        </ResizablePanelGroup>
                    ) : (
                        <ChatPane tabId={activeTab.id} />
                    )}
                </div>
            </AppSidebarInset>
        </SidebarProvider>
    );
}
