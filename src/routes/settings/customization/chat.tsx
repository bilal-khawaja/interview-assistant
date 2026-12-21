import { createFileRoute } from '@tanstack/react-router';
import { SettingRow, SettingsPage } from '@/components/settings-page';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { SettingsDropdown } from '@/components/settings-dropdown';
import { useWebSearchSetting } from '@/lib/use-web-search-setting';
import { useReasoningSetting } from '@/lib/use-reasoning-setting';

export const Route = createFileRoute('/settings/customization/chat')({
    component: ChatPreferences,
});

const EFFORTS = ['minimal', 'low', 'medium', 'high'].map((effort) => ({
    value: effort,
    label: effort[0].toUpperCase() + effort.slice(1),
}));

function ChatPreferences() {
    const [webSearch, setWebSearch] = useWebSearchSetting();
    const [reasoning, setReasoning] = useReasoningSetting();

    return (
        <SettingsPage title="Chat" description="Default behavior for new messages.">
            <div className="space-y-4">
                <SettingRow label="Web search" description="Let supported models search the web." htmlFor="web-search">
                    <Switch id="web-search" checked={webSearch} onCheckedChange={setWebSearch} />
                </SettingRow>
                <Separator />
                <SettingRow label="Reasoning" description="Show the model's thinking on supported models." htmlFor="reasoning">
                    <Switch id="reasoning" checked={reasoning} onCheckedChange={setReasoning} />
                </SettingRow>
                <Separator />
                <SettingRow label="Reasoning effort" description="Coming soon. Set from the chat toolbar for now.">
                    <div className="w-32">
                        <SettingsDropdown id="reasoning-effort" value="medium" options={EFFORTS} onChange={() => {}} disabled />
                    </div>
                </SettingRow>
            </div>
        </SettingsPage>
    );
}
