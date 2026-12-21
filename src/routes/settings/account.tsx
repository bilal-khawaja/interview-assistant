import { createFileRoute } from '@tanstack/react-router';
import { SettingRow, SettingsPage } from '@/components/settings-page';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { authStore, useAuth } from '@/lib/auth-client';
import { useMeetings } from '@/lib/transcript-client';

export const Route = createFileRoute('/settings/account')({
    component: AccountSettings,
});

function AccountSettings() {
    const { auth, busy } = useAuth();
    const meetings = useMeetings();
    const user = auth.status === 'signedIn' ? auth.user : null;

    return (
        <SettingsPage title="Profile" description="The account your meetings and meeting chats belong to.">
            <div className="space-y-4">
                <SettingRow label="Name">
                    <span className="text-sm">{user?.name ?? '-'}</span>
                </SettingRow>
                <SettingRow label="Email">
                    <span className="text-sm">{user?.email ?? '-'}</span>
                </SettingRow>
                <SettingRow label="Backend" description="Set under Customization, Meetings Backend.">
                    <span className="text-sm text-muted-foreground">{meetings.backendUrl}</span>
                </SettingRow>
            </div>
            <Separator />
            <SettingRow
                label="Sign out"
                description={
                    meetings.runningHere
                        ? 'The meeting you are running will be ended first.'
                        : 'Your meetings and chats stay on your account. Chats on this device are kept for when you sign in again.'
                }
            >
                <Button variant="secondary" size="sm" className="h-7 px-3 text-xs md:h-7" disabled={busy || !user} onClick={() => void authStore.signOut()}>
                    {busy && <Spinner className="mr-2 size-4" />}
                    Sign out
                </Button>
            </SettingRow>
        </SettingsPage>
    );
}
