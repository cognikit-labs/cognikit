import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  type ChatSnapshot,
  type ChatStore,
  type UseChatOptions,
  createChatStore,
} from './chat-store.js';

/** What `useChat` returns: the chat state plus actions. */
export interface UseChatHelpers
  extends ChatSnapshot,
    Omit<ChatStore, 'subscribe' | 'getSnapshot'> {}

/**
 * Chat with your backend from a React component. The conversation, the
 * streaming reply and the request status update as chunks arrive.
 *
 * Options may change between renders (headers, callbacks); each request
 * uses the latest ones. A request still running when the component
 * unmounts is aborted.
 *
 * @example
 * ```tsx
 * const { messages, status, send, stop } = useChat({ api: '/api/chat' });
 * ```
 */
export function useChat(options: UseChatOptions): UseChatHelpers {
  // Read through a ref so the store always sees the latest options.
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [store] = useState(() => createChatStore(() => optionsRef.current));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => () => store.stop(), [store]);

  return useMemo(
    () => ({
      ...snapshot,
      send: store.send,
      stop: store.stop,
      retry: store.retry,
      addToolResult: store.addToolResult,
      setMessages: store.setMessages,
      reset: store.reset,
    }),
    [snapshot, store],
  );
}
