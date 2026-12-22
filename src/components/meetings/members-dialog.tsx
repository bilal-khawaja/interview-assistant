import { useCallback, useEffect, useState } from 'react';
import { IconCheck, IconCopy, IconTrash } from '@tabler/icons-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { FIELD_SM, SettingsDropdown } from '@/components/settings-dropdown';
import { Badge } from '@/components/ui/badge';
import { YELLOW } from '@/components/meetings/meeting-people';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/spinner';
import { copyToClipboard } from '@/lib/clipboard-client';
import { meetingAccess } from '@/lib/meeting-access-client';
import type { ApiResult, CreatedInvite, Meeting, MeetingInvite, MeetingMember } from '@/types/transcript';

const EXPIRIES = [
    { value: '60', label: '1 hour' },
    { value: '1440', label: '24 hours' },
    { value: '10080', label: '7 days' },
] as const;

const BUTTON_SM = 'h-8 px-3 text-xs md:h-8';

function when(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function uses(invite: MeetingInvite): string {
    return invite.maxUses === null ? `${invite.useCount} joined` : `${invite.useCount} of ${invite.maxUses} used`;
}

/**
 * Who is in a meeting, for everyone in it. The host also hands out links and takes people out;
 * a participant only sees the list.
 */
export function MembersDialog({
    open,
    onOpenChange,
    meeting,
    canManage,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    meeting: Meeting;
    canManage: boolean;
}) {
    const [invites, setInvites] = useState<MeetingInvite[]>([]);
    const [members, setMembers] = useState<MeetingMember[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [expiry, setExpiry] = useState<string>('1440');
    const [maxUses, setMaxUses] = useState('');
    const [creating, setCreating] = useState(false);
    const [created, setCreated] = useState<CreatedInvite | null>(null);
    const [copied, setCopied] = useState(false);

    const reload = useCallback(async () => {
        setLoading(true);
        const [inv, mem] = await Promise.all([
            canManage ? meetingAccess.listInvites(meeting.id) : Promise.resolve<ApiResult<{ invites: MeetingInvite[] }>>({ invites: [] }),
            meetingAccess.listMembers(meeting.id),
        ]);
        setLoading(false);
        if (inv.error !== undefined) setError(inv.error);
        else setInvites(inv.invites);
        if (mem.error !== undefined) setError(mem.error);
        else setMembers(mem.members);
    }, [meeting.id, canManage]);

    useEffect(() => {
        if (!open) return;
        setError(null);
        setCreated(null);
        setCopied(false);
        void reload();
        // New people join while the dialog is open, so keep the list fresh.
        const timer = setInterval(() => void reload(), 5_000);
        return () => clearInterval(timer);
    }, [open, reload]);

    const create = async () => {
        const limit = maxUses.trim() === '' ? null : Number(maxUses);
        if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
            setError('Maximum people must be a whole number from 1 to 100, or empty for no limit.');
            return;
        }
        setCreating(true);
        setError(null);
        const result = await meetingAccess.createInvite(meeting.id, { expiresInMinutes: Number(expiry), maxUses: limit });
        setCreating(false);
        if (result.error !== undefined) {
            setError(result.status === 409 ? 'This meeting has ended, so it cannot take new people.' : result.error);
            return;
        }
        setCreated(result.invite);
        setCopied(false);
        void reload();
    };

    const copy = async () => {
        if (!created) return;
        if (await copyToClipboard(created.url)) {
            setCopied(true);
            setError(null);
        } else {
            setError('Could not copy. Select the link and copy it yourself.');
        }
    };

    const revoke = async (invite: MeetingInvite) => {
        const result = await meetingAccess.revokeInvite(meeting.id, invite.id);
        if (result.error !== undefined && result.status !== 404) setError(result.error);
        if (created?.id === invite.id) setCreated(null);
        void reload();
    };

    const remove = async (member: MeetingMember) => {
        const result = await meetingAccess.removeMember(meeting.id, member.userId);
        if (result.error !== undefined && result.status !== 404) setError(result.error);
        void reload();
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{canManage ? 'Invite people' : 'People in this meeting'}</DialogTitle>
                    <DialogDescription>
                        {canManage
                            ? 'Anyone with an account who opens a link you make can join this meeting and speak in it. Send the link yourself; it works until it expires, runs out, or you revoke it.'
                            : 'Everyone who is in this meeting right now. The host can add or remove people.'}
                    </DialogDescription>
                </DialogHeader>

                {error && (
                    <Alert key={error} variant="destructive" onDismiss={() => setError(null)}>
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}

                {canManage && meeting.status !== 'ended' && (
                    <section className="space-y-2">
                        <h3 className="text-sm font-semibold text-foreground">Generate link</h3>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="w-36">
                                <SettingsDropdown
                                    id="invite-expiry"
                                    ariaLabel="Link works for"
                                    className={FIELD_SM}
                                    value={expiry}
                                    options={EXPIRIES}
                                    onChange={setExpiry}
                                />
                            </div>
                            <Input
                                id="invite-uses"
                                aria-label="Most people"
                                inputMode="numeric"
                                className={cn(FIELD_SM, 'w-36')}
                                placeholder="Most people: no limit"
                                value={maxUses}
                                onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ''))}
                            />
                            <Button className={BUTTON_SM} disabled={creating} onClick={() => void create()}>
                                {creating && <Spinner className="mr-2 size-3.5" />}
                                Generate
                            </Button>
                        </div>

                        {created && (
                            <Field className="gap-1.5">
                                <FieldLabel htmlFor="invite-link">New link</FieldLabel>
                                <div className="flex gap-2">
                                    <Input
                                        id="invite-link"
                                        className={FIELD_SM}
                                        readOnly
                                        value={created.url}
                                        onFocus={(e) => e.target.select()}
                                    />
                                    <Button
                                        variant="secondary"
                                        size="icon"
                                        className="size-8 shrink-0 md:size-8"
                                        aria-label="Copy link"
                                        onClick={() => void copy()}
                                    >
                                        {copied ? <IconCheck className="size-3.5" /> : <IconCopy className="size-3.5" />}
                                    </Button>
                                </div>
                                <FieldDescription className="text-xs">
                                    This is the only time the link is shown. Expires {when(created.expiresAt)}.
                                </FieldDescription>
                            </Field>
                        )}
                    </section>
                )}

                {canManage && (
                <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground">Active links</h3>
                    {invites.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'No active links.'}</p>
                    ) : (
                        <ul className="space-y-1">
                            {invites.map((invite) => (
                                <li key={invite.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                                    <span className="min-w-0 flex-1">
                                        Made {when(invite.createdAt)}
                                        <span className="block text-xs text-muted-foreground">
                                            Expires {when(invite.expiresAt)} · {uses(invite)}
                                        </span>
                                    </span>
                                    <Button variant="ghost" size="sm" className="h-7 text-xs md:h-7" onClick={() => void revoke(invite)}>
                                        Revoke
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
                )}

                <section className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground">Members</h3>
                    {members.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'Nobody is here yet.'}</p>
                    ) : (
                        <ul className="space-y-1">
                            {members.map((member) => (
                                <li key={member.userId} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-medium">
                                            {member.name}
                                            {member.role === 'owner' && <Badge className={cn('ml-2 font-medium', YELLOW)}>Host</Badge>}
                                        </span>
                                        {member.email && (
                                            <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
                                        )}
                                    </span>
                                    {canManage && member.role === 'participant' && (
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="size-7"
                                            aria-label={`Remove ${member.name}`}
                                            onClick={() => void remove(member)}
                                        >
                                            <IconTrash className="size-4" />
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </DialogContent>
        </Dialog>
    );
}
