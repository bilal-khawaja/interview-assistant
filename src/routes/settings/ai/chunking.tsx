import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { NotWiredNotice, SaveBar } from '@/components/provider-notice';
import { FIELD } from '@/components/settings-dropdown';
import { SettingField, SettingsPage } from '@/components/settings-page';
import { Input } from '@/components/ui/input';

// Hides the browser's up and down arrows; the field still takes numbers only.
const NO_SPINNER = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

export const Route = createFileRoute('/settings/ai/chunking')({
    component: ChunkingSettings,
});

function ChunkingSettings() {
    const [chunkSize, setChunkSize] = useState('1000');
    const [overlap, setOverlap] = useState('20');

    return (
        <SettingsPage title="Text Splitter & Chunking" description="How documents are split before they are embedded.">
            <NotWiredNotice plain />
            <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                    Only change these if you understand how splitting affects retrieval.
                </p>
                <SettingField
                    label="Text Chunk Size"
                    htmlFor="chunk-size"
                    description="Maximum number of characters in a single chunk."
                >
                    <Input
                        id="chunk-size"
                        className={`${FIELD} ${NO_SPINNER}`}
                        type="number"
                        min={1}
                        value={chunkSize}
                        onChange={(e) => setChunkSize(e.target.value)}
                    />
                </SettingField>
                <SettingField
                    label="Text Chunk Overlap"
                    htmlFor="chunk-overlap"
                    description="Characters shared between neighboring chunks."
                >
                    <Input
                        id="chunk-overlap"
                        className={`${FIELD} ${NO_SPINNER}`}
                        type="number"
                        min={0}
                        value={overlap}
                        onChange={(e) => setOverlap(e.target.value)}
                    />
                </SettingField>
            </div>
            <SaveBar />
        </SettingsPage>
    );
}
