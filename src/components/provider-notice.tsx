import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

const NOT_WIRED = 'Not saved yet. Values entered here stay on this page, and keys are still read from the environment.';

export function NotWiredNotice({ plain }: { plain?: boolean }) {
    if (plain) return <p className="text-sm text-muted-foreground">{NOT_WIRED}</p>;

    return (
        <Alert dismissible={false}>
            <AlertDescription>{NOT_WIRED}</AlertDescription>
        </Alert>
    );
}

export function SaveBar() {
    return (
        <div className="flex justify-end">
            <Button disabled>Save</Button>
        </div>
    );
}
