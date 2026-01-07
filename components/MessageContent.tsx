import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { LazyImage } from './LazyMedia';

type MessageContentProps = {
  content: string;
  onOpenImage?: (url: string) => void;
};

const linkRegex = /https?:\/\/[^\s]+/g;

const getLinks = (content: string) => {
  const matches = content.match(linkRegex) || [];
  const unique = Array.from(new Set(matches));
  return unique.slice(0, 5);
};

const isImageUrl = (url: string) => /\.(png|jpe?g|webp|gif)$/i.test(url);

export const MessageContent: React.FC<MessageContentProps> = ({ content, onOpenImage }) => {
  const links = useMemo(() => getLinks(content), [content]);

  return (
    <div
      className="space-y-2 max-w-full min-w-0 break-words"
      style={{ overflowWrap: 'anywhere' }}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>
              {children}
            </p>
          ),
          li: ({ children }) => (
            <li className="break-words" style={{ overflowWrap: 'anywhere' }}>
              {children}
            </li>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-orbit-accent hover:underline break-words"
              style={{ overflowWrap: 'anywhere' }}
            >
              {children}
            </a>
          ),
          code: ({ inline, children }) => {
            if (inline) {
              return (
                <code
                  className="bg-orbit-900/60 border border-orbit-700 px-1 py-0.5 rounded text-xs break-words whitespace-pre-wrap"
                  style={{ overflowWrap: 'anywhere' }}
                >
                  {children}
                </code>
              );
            }
            return (
              <pre
                className="bg-orbit-900/80 border border-orbit-700 rounded-lg p-3 text-xs whitespace-pre-wrap break-words max-w-full overflow-x-auto"
                style={{ overflowWrap: 'anywhere' }}
              >
                <code className="break-words whitespace-pre-wrap" style={{ overflowWrap: 'anywhere' }}>
                  {children}
                </code>
              </pre>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-orbit-600 pl-3 text-gray-400">
              {children}
            </blockquote>
          )
        }}
      >
        {content}
      </ReactMarkdown>

      {links.length > 0 && (
        <div className="space-y-2">
          {links.map((url) => (
            <div key={url} className="rounded-lg border border-orbit-700/60 bg-orbit-800/60 p-2">
              {isImageUrl(url) ? (
                <LazyImage
                  src={url}
                  alt="link preview"
                  imgClassName="block max-w-full max-h-[240px] rounded-md h-auto"
                  onClick={() => onOpenImage?.(url)}
                />
              ) : (
                <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-gray-300 hover:text-white min-w-0">
                  <span className="text-gray-500">Link</span>
                  <span className="break-all">{url.replace(/^https?:\/\//, '')}</span>
                  <span className="ml-auto text-xs text-orbit-accent">Open</span>
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
