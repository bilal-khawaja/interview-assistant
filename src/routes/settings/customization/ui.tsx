import { createFileRoute } from '@tanstack/react-router';
import { SettingRow, SettingsPage } from '@/components/settings-page';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Theme } from '@/components/ui/theme';
import { useStreamSetting } from '@/lib/use-stream-setting';
import { useOpacitySetting } from '@/lib/use-opacity-setting';
import { useClickThroughSetting } from '@/lib/use-click-through-setting';

export const Route = createFileRoute('/settings/customization/ui')({
    component: UiPreferences,
});

function UiPreferences() {
    const [stream, setStream] = useStreamSetting();
    const [opacity, setOpacity] = useOpacitySetting();
    const [clickThrough, setClickThrough] = useClickThroughSetting();

    return (
        <SettingsPage title="UI Preferences" description="Control how the window looks and responds.">
            <div className="space-y-4">
                <SettingRow label="Theme" description="Light, dark, or match the system.">
                    <Theme />
                </SettingRow>
                <Separator />
                <SettingRow label="Streaming response" description="Show replies as they are generated." htmlFor="stream">
                    <Switch id="stream" checked={stream} onCheckedChange={setStream} />
                </SettingRow>
                <Separator />
                <SettingRow label="Window opacity" description="Make the window see-through." htmlFor="opacity">
                    <span className="w-10 text-right text-xs text-muted-foreground">{Math.round(opacity * 100)}%</span>
                    <Slider
                        id="opacity"
                        className="w-32"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={[opacity]}
                        onValueChange={([v]) => setOpacity(v)}
                    />
                </SettingRow>
                <Separator />
                <SettingRow
                    label="Click-through"
                    description={clickThrough ? 'Press Ctrl+Shift+X to regain control.' : 'Let clicks pass through the window.'}
                    htmlFor="click-through"
                >
                    <Switch id="click-through" checked={clickThrough} onCheckedChange={setClickThrough} />
                </SettingRow>
            </div>
        </SettingsPage>
    );
}
