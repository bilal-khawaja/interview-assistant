import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { StreamingCodeBlock } from '@/components/streaming-code-block';
import { cn } from '@/lib/utils';

// Outside the component: new renderers on each render would remount every code block.
const COMPONENTS = {
    pre: StreamingCodeBlock,
    code: ({ className, children, ...props }: React.ComponentProps<'code'>) => {
        const isBlock = /language-/.test(className ?? '');
        if (!isBlock) {
            return (
                <code className="inline-code" {...props}>
                    {children}
                </code>
            );
        }
        return (
            <code className={className} {...props}>
                {children}
            </code>
        );
    },
};

export function MarkdownRenderer({ content, className }: { content: string; className?: string }) {
    return (
        <div className={cn('prose-basic', className)}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
                {content}
            </ReactMarkdown>
        </div>
    );
}
