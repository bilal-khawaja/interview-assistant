import { useLocation, useNavigate } from '@tanstack/react-router';
import { IconColumns2, IconPlus, IconRobot, IconX } from '@tabler/icons-react';
import { SidebarMenuItem } from '@/components/ui/sidebar';
import { useChatTabsStore } from '@/lib/chat-tabs-store';
import { closeChatTab } from '@/lib/meeting-chat-actions';
import { MODELS } from '@/lib/models';
import { cn } from '@/lib/utils';

const ACTION_CLASS =
    'flex size-5 cursor-pointer items-center justify-center rounded text-sidebar-foreground/60 hover:bg-black/10 hover:text-sidebar-accent-foreground';

/** The "Chats" sidebar entry: a button for a new chat, with every chat listed below it. */
export function ChatNav() {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const tabs = useChatTabsStore((s) => s.tabs);
    const activeTabId = useChatTabsStore((s) => s.activeTabId);
    const pinnedTabId = useChatTabsStore((s) => s.pinnedTabId);
    const setActiveTabId = useChatTabsStore((s) => s.setActiveTabId);
    const setPinnedTabId = useChatTabsStore((s) => s.setPinnedTabId);
    const createTab = useChatTabsStore((s) => s.createTab);
    const onChats = pathname === '/ai';

    const show = () => {
        if (!onChats) void navigate({ to: '/ai' });
    };

    const toggleSplit = (tabId: string) => {
        if (pinnedTabId === tabId) {
            setPinnedTabId(null);
            return;
        }
        if (tabId === activeTabId) {
            // Splitting the active chat against itself does nothing, so a new one opens beside it.
            setPinnedTabId(createTab(MODELS[0].value));
            setActiveTabId(tabId);
        } else {
            setPinnedTabId(tabId);
        }
        show();
    };

    return (
        <SidebarMenuItem>
            <div className="relative">
                {/* A heading, not a destination: the chats under it are what gets selected. */}
                <div className="flex h-8 cursor-default select-none items-center gap-2 p-2 text-[10px] font-semibold tracking-wide text-sidebar-foreground/70">
                    <IconRobot className="size-4 shrink-0" />
                    Chats
                </div>
                <button
                    type="button"
                    aria-label="New chat"
                    title="New chat"
                    className={cn(ACTION_CLASS, 'absolute top-1.5 right-1.5')}
                    onClick={() => {
                        createTab(MODELS[0].value);
                        show();
                    }}
                >
                    <IconPlus className="size-3.5" />
                </button>
            </div>

            <ul className="mt-1 ml-3 space-y-0.5 border-l border-sidebar-border pl-2">
                {/* Newest first. */}
                {[...tabs].reverse().map((tab) => (
                    <li key={tab.id} className="group/chat relative">
                        <button
                            type="button"
                            title={tab.title}
                            aria-current={onChats && tab.id === activeTabId}
                            className={cn(
                                'block w-full cursor-pointer truncate rounded-md py-1.5 pr-12 pl-2 text-left text-[10px] font-semibold tracking-wide hover:bg-sidebar-accent/60',
                                onChats && tab.id === activeTabId
                                    ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                                    : 'text-sidebar-foreground/70',
                            )}
                            onClick={() => {
                                setActiveTabId(tab.id);
                                show();
                            }}
                        >
                            {tab.title}
                        </button>
                        <div className="absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 group-hover/chat:opacity-100 focus-within:opacity-100">
                            {tab.type !== 'browser' && (
                                <button
                                    type="button"
                                    aria-label={pinnedTabId === tab.id ? `Unpin ${tab.title}` : `Open ${tab.title} in split view`}
                                    title={pinnedTabId === tab.id ? 'Close split view' : 'Split view'}
                                    className={cn(ACTION_CLASS, pinnedTabId === tab.id && 'bg-black/10')}
                                    onClick={() => toggleSplit(tab.id)}
                                >
                                    <IconColumns2 className="size-3" />
                                </button>
                            )}
                            <button
                                type="button"
                                aria-label={`Close ${tab.title}`}
                                title="Remove"
                                className={ACTION_CLASS}
                                onClick={() => closeChatTab(tab.id)}
                            >
                                <IconX className="size-3" />
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </SidebarMenuItem>
    );
}
