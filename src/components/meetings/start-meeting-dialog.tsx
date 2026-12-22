import { useEffect, useState } from 'react';
import { IconBrandYoutube, IconMicrophone } from '@tabler/icons-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { FIELD, SettingsDropdown } from '@/components/settings-dropdown';
import { Spinner } from '@/components/ui/spinner';
import { transcriptStore } from '@/lib/transcript-client';
import { useMicrophones } from '@/lib/use-microphones';
import type { MeetingsState } from '@/lib/transcript-store';
import { cn } from '@/lib/utils';
import type { MeetingSource } from '@/types/transcript';

const DEFAULT_YOUTUBE_SECONDS = 120;
const MAX_YOUTUBE_SECONDS = 600;

function SourceCard({
    active,
    onClick,
    icon: Icon,
    title,
    text,
}: {
    active: boolean;
    onClick: () => void;
    icon: typeof IconMicrophone;
    title: string;
    text: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={cn(
                'flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors',
                active ? 'border-primary bg-accent' : 'hover:bg-accent/50',
            )}
        >
            <Icon className="size-5" />
            <span className="text-sm font-medium">{title}</span>
            <span className="text-xs text-muted-foreground">{text}</span>
        </button>
    );
}

export function StartMeetingDialog({
    open,
    onOpenChange,
    state,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    state: MeetingsState;
}) {
    const [source, setSource] = useState<MeetingSource>('live');
    const [title, setTitle] = useState('');
    const [url, setUrl] = useState('');
    const [seconds, setSeconds] = useState(String(DEFAULT_YOUTUBE_SECONDS));
    const { devices, deviceId, setDeviceId, error: devicesError } = useMicrophones(open && source === 'live');

    useEffect(() => {
        if (open) transcriptStore.clearError();
    }, [open]);

    const youtubeSeconds = Number(seconds);
    const youtubeValid =
        url.trim().length > 0 &&
        Number.isInteger(youtubeSeconds) &&
        youtubeSeconds >= 1 &&
        youtubeSeconds <= MAX_YOUTUBE_SECONDS;
    const canStart = !state.starting && (source === 'live' ? devices.length > 0 : youtubeValid);

    const submit = async () => {
        const trimmed = title.trim() || undefined;
        const started =
            source === 'live'
                ? await transcriptStore.startMeeting({ source: 'live', title: trimmed }, deviceId || undefined)
                : await transcriptStore.startMeeting({
                      source: 'youtube',
                      url: url.trim(),
                      title: trimmed,
                      maxSeconds: youtubeSeconds,
                  });
        if (started) {
            onOpenChange(false);
            setTitle('');
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !state.starting && onOpenChange(next)}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>Start a meeting</DialogTitle>
                    <DialogDescription>Choose what to transcribe. You can end the meeting at any time.</DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-2 gap-3">
                    <SourceCard
                        active={source === 'live'}
                        onClick={() => setSource('live')}
                        icon={IconMicrophone}
                        title="Realtime speech-to-text"
                        text="Transcribe your microphone or headset live."
                    />
                    <SourceCard
                        active={source === 'youtube'}
                        onClick={() => setSource('youtube')}
                        icon={IconBrandYoutube}
                        title="YouTube audio test"
                        text="Transcribe a video's audio to try things out."
                    />
                </div>

                <div className="space-y-3">
                    <Field>
                        <FieldLabel htmlFor="meeting-title">Title (optional)</FieldLabel>
                        <Input
                            id="meeting-title"
                            className={FIELD}
                            value={title}
                            maxLength={200}
                            placeholder={source === 'live' ? 'Live meeting' : 'Defaults to the video link'}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                    </Field>

                    {source === 'live' ? (
                        <Field>
                            <FieldLabel htmlFor="meeting-mic">Microphone</FieldLabel>
                            <SettingsDropdown
                                id="meeting-mic"
                                value={deviceId}
                                options={devices.map((d) => ({ value: d.deviceId, label: d.label }))}
                                onChange={setDeviceId}
                                disabled={devices.length === 0}
                                placeholder={devicesError ?? 'No microphone found'}
                            />
                            <FieldDescription>
                                Headsets appear here once connected. Plug yours in and it shows up in the list.
                            </FieldDescription>
                        </Field>
                    ) : (
                        <>
                            <Field>
                                <FieldLabel htmlFor="meeting-url">YouTube link</FieldLabel>
                                <Input
                                    id="meeting-url"
                                    className={FIELD}
                                    value={url}
                                    placeholder="https://www.youtube.com/watch?v=…"
                                    onChange={(e) => setUrl(e.target.value)}
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="meeting-seconds">Transcribe the first (seconds)</FieldLabel>
                                <Input
                                    id="meeting-seconds"
                                    inputMode="numeric"
                                    className={cn(FIELD, 'w-32')}
                                    value={seconds}
                                    onChange={(e) => setSeconds(e.target.value.replace(/\D/g, ''))}
                                />
                                <FieldDescription>Up to {MAX_YOUTUBE_SECONDS} seconds.</FieldDescription>
                            </Field>
                        </>
                    )}
                </div>

                {state.error && (
                    <Alert key={state.error} variant="destructive" onDismiss={() => transcriptStore.clearError()}>
                        <AlertDescription>{state.error}</AlertDescription>
                    </Alert>
                )}

                <DialogFooter>
                    <Button variant="secondary" disabled={state.starting} onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button disabled={!canStart} onClick={() => void submit()}>
                        {state.starting && <Spinner className="mr-2 size-4" />}
                        {state.starting ? 'Starting…' : 'Start'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
