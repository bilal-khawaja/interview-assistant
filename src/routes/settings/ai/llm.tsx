import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { NotWiredNotice, SaveBar } from '@/components/provider-notice';
import { FIELD, SettingsDropdown } from '@/components/settings-dropdown';
import { SecretInput } from '@/components/secret-input';
import { SettingField, SettingsPage } from '@/components/settings-page';
import { MODELS } from '@/lib/models';

export const Route = createFileRoute('/settings/ai/llm')({
    component: LlmSettings,
});

const PROVIDERS = [
    { value: 'openai', label: 'OpenAI', keyLabel: 'OpenAI API Key', placeholder: 'sk-...' },
    { value: 'anthropic', label: 'Anthropic', keyLabel: 'Anthropic API Key', placeholder: 'sk-ant-...' },
    { value: 'gemini', label: 'Google Gemini', keyLabel: 'Google AI API Key', placeholder: 'AIza...' },
] as const;

const FEATURE_BADGE = 'bg-blue-50 text-blue-700 hover:bg-blue-50 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-950';

function LlmSettings() {
    const [provider, setProvider] = useState<(typeof PROVIDERS)[number]['value']>('openai');
    const [apiKey, setApiKey] = useState('');
    const [model, setModel] = useState<string>(MODELS[0].value);
    const active = PROVIDERS.find((p) => p.value === provider) ?? PROVIDERS[0];
    const selectedModel = MODELS.find((m) => m.value === model);

    return (
        <SettingsPage title="LLM" description="The chat model and provider credentials used for conversations.">
            <NotWiredNotice plain />
            <div className="space-y-4">
                <SettingField label="Provider" htmlFor="llm-provider">
                    <SettingsDropdown
                        id="llm-provider"
                        value={provider}
                        options={PROVIDERS}
                        onChange={(v) => setProvider(v as typeof provider)}
                    />
                </SettingField>
                <SettingField label={active.keyLabel} htmlFor="llm-key" description="Hidden by default. Toggle to reveal.">
                    <SecretInput
                        id="llm-key"
                        className={FIELD}
                        placeholder={active.placeholder}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                    />
                </SettingField>
                <SettingField label="Chat Model Selection" htmlFor="llm-model">
                    <SettingsDropdown
                        id="llm-model"
                        value={model}
                        options={MODELS}
                        onChange={setModel}
                        disabled={provider !== 'openai'}
                    />
                    {provider === 'openai' && selectedModel && (selectedModel.webSearch || selectedModel.reasoning) && (
                        <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium">Features:</p>
                            {selectedModel.webSearch && <Badge className={FEATURE_BADGE}>Web search</Badge>}
                            {selectedModel.reasoning && <Badge className={FEATURE_BADGE}>Reasoning</Badge>}
                        </div>
                    )}
                </SettingField>
            </div>
            <SaveBar />
        </SettingsPage>
    );
}
