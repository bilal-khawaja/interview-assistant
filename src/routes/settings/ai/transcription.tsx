import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { NotWiredNotice, SaveBar } from '@/components/provider-notice';
import { FIELD, SettingsDropdown } from '@/components/settings-dropdown';
import { SecretInput } from '@/components/secret-input';
import { SettingField, SettingsPage } from '@/components/settings-page';

export const Route = createFileRoute('/settings/ai/transcription')({
    component: TranscriptionSettings,
});

const PROVIDERS = [
    { value: 'openai', label: 'OpenAI Whisper' },
    { value: 'local', label: 'Built-in (local Whisper)' },
];

const MODELS = [{ value: 'whisper-1', label: 'whisper-1' }];

function TranscriptionSettings() {
    const [provider, setProvider] = useState('openai');
    const [apiKey, setApiKey] = useState('');

    return (
        <SettingsPage title="Transcription Model" description="Speech-to-text used for audio and realtime input.">
            <NotWiredNotice plain />
            <div className="space-y-4">
                <SettingField label="Provider" htmlFor="stt-provider">
                    <SettingsDropdown id="stt-provider" value={provider} options={PROVIDERS} onChange={setProvider} />
                </SettingField>
                {provider === 'openai' && (
                    <SettingField label="OpenAI API Key" htmlFor="stt-key">
                        <SecretInput
                            id="stt-key"
                            className={FIELD}
                            placeholder="sk-..."
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                        />
                    </SettingField>
                )}
                <SettingField label="Model" htmlFor="stt-model">
                    <SettingsDropdown id="stt-model" value="whisper-1" options={MODELS} onChange={() => {}} disabled />
                </SettingField>
            </div>
            <SaveBar />
        </SettingsPage>
    );
}
