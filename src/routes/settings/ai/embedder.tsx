import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { NotWiredNotice, SaveBar } from '@/components/provider-notice';
import { FIELD, SettingsDropdown } from '@/components/settings-dropdown';
import { SecretInput } from '@/components/secret-input';
import { SettingField, SettingsPage } from '@/components/settings-page';

export const Route = createFileRoute('/settings/ai/embedder')({
    component: EmbedderSettings,
});

const PROVIDERS = [{ value: 'openai', label: 'OpenAI' }];

const EMBEDDING_MODELS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002'].map((m) => ({
    value: m,
    label: m,
}));

function EmbedderSettings() {
    const [model, setModel] = useState(EMBEDDING_MODELS[0].value);
    const [apiKey, setApiKey] = useState('');

    return (
        <SettingsPage title="Embedding Model" description="Turns documents and queries into vectors for retrieval.">
            <NotWiredNotice plain />
            <div className="space-y-4">
                <SettingField label="Embedding Provider" htmlFor="embed-provider">
                    <SettingsDropdown id="embed-provider" value="openai" options={PROVIDERS} onChange={() => {}} disabled />
                </SettingField>
                <SettingField label="OpenAI API Key" htmlFor="embed-key">
                    <SecretInput
                        id="embed-key"
                        className={FIELD}
                        placeholder="sk-..."
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                    />
                </SettingField>
                <SettingField
                    label="Model Preference"
                    htmlFor="embed-model"
                    description="Changing the model requires re-embedding existing documents."
                >
                    <SettingsDropdown id="embed-model" value={model} options={EMBEDDING_MODELS} onChange={setModel} />
                </SettingField>
            </div>
            <SaveBar />
        </SettingsPage>
    );
}
