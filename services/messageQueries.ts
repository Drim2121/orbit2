import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend } from './backend';
import type { Message } from '../types';

export const useChannelMessages = (channelId: string) => {
  const queryClient = useQueryClient();
  const sortMessages = (list: Message[]) => {
    const map = new Map<string, Message>();
    list.forEach((msg) => {
      if (!msg?.id) return;
      map.set(msg.id, msg);
    });
    const items = Array.from(map.values());
    items.sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      if (ta !== tb) return ta - tb;
      return a.id.localeCompare(b.id);
    });
    return items;
  };

  useEffect(() => {
    if (!channelId) return;
    const updateList = (updater: (list: Message[]) => Message[]) => {
      queryClient.setQueryData(['messages', channelId], (prev: any) => {
        const list = Array.isArray(prev?.messages) ? prev.messages : Array.isArray(prev) ? prev : [];
        const next = sortMessages(updater(list));
        return {
          messages: next,
          nextCursor: prev?.nextCursor ?? null
        };
      });
    };

    const unsubChanged = backend.subscribe(`messagesChanged:${channelId}`, (msgs: Message[]) => {
      const normalized = sortMessages(Array.isArray(msgs) ? msgs : []);
      const nextCursor = normalized.length
        ? `${Math.min(...normalized.map((m) => new Date(m.createdAt).getTime()))}:${normalized[0]?.id || ''}`
        : null;
      queryClient.setQueryData(['messages', channelId], { messages: normalized, nextCursor });
    });
    const unsubNew = backend.subscribe(`message:${channelId}`, (msg: Message) => {
      updateList((list) => {
        if (list.some((item) => item.id === msg.id)) return list;
        return [...list, msg];
      });
    });
    const unsubUpdated = backend.subscribe(`messageUpdated:${channelId}`, (msg: Message) => {
      updateList((list) => list.map((item) => (item.id === msg.id ? { ...item, ...msg } : item)));
    });
    const unsubDeleted = backend.subscribe(`messageDeleted:${channelId}`, (payload: { messageId: string; deletedAt?: number; deletedBy?: string }) => {
      updateList((list) =>
        list.map((item) =>
          item.id === payload.messageId
            ? { ...item, content: '', attachments: [], deletedAt: payload.deletedAt || Date.now(), deletedBy: payload.deletedBy || null }
            : item
        )
      );
    });
    const unsubReaction = backend.subscribe(`messageReaction:${channelId}`, (payload: { messageId: string; reactions?: any }) => {
      updateList((list) => list.map((item) => (item.id === payload.messageId ? { ...item, reactions: payload.reactions || {} } : item)));
    });
    return () => {
      unsubChanged();
      unsubNew();
      unsubUpdated();
      unsubDeleted();
      unsubReaction();
    };
  }, [channelId, queryClient]);

  return useQuery({
    queryKey: ['messages', channelId],
    queryFn: () => backend.getMessages(channelId, { limit: 50 }),
    staleTime: 20000,
    refetchOnWindowFocus: false
  });
};

export const useChannelPins = (channelId: string) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!channelId) return;
    const unsubPins = backend.subscribe(`pinsUpdated:${channelId}`, () => {
      queryClient.invalidateQueries({ queryKey: ['pins', channelId] });
    });
    return () => unsubPins();
  }, [channelId, queryClient]);
  return useQuery({
    queryKey: ['pins', channelId],
    queryFn: () => backend.getChannelPins(channelId),
    staleTime: 15000,
    refetchOnWindowFocus: false
  });
};

export const useChannelSearch = (channelId: string, q: string) => {
  return useQuery({
    queryKey: ['search', channelId, q],
    queryFn: () => backend.searchChannelMessages(channelId, q, 50),
    enabled: Boolean(q && q.trim()),
    staleTime: 5000,
    refetchOnWindowFocus: false
  });
};

export const useGlobalSearch = (userId: string | null, q: string) => {
  return useQuery({
    queryKey: ['search', 'global', userId, q],
    queryFn: () => backend.searchMessagesGlobal(userId || '', q, 100),
    enabled: Boolean(userId && q && q.trim()),
    staleTime: 5000,
    refetchOnWindowFocus: false
  });
};

export const useMessagesAround = (channelId: string, messageId: string | null) => {
  return useQuery({
    queryKey: ['messagesAround', channelId, messageId],
    queryFn: () => backend.getMessagesAround(channelId, messageId, 30),
    enabled: Boolean(channelId && messageId),
    staleTime: 0,
    refetchOnWindowFocus: false
  });
};
