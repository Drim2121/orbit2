import React, { useEffect, useMemo, useState } from 'react';
import { NewsPost, User } from '../types';
import { backend } from '../services/backend';
import { ImageLightbox, NewsPostModal } from './Modals';
import { Icons } from './Icons';

interface NewsViewProps {
  lang: 'en' | 'ru';
  currentUser: User | null;
}

const getApiBaseUrl = () => {
  const v = import.meta.env as any;
  const fromEnv =
    (v.VITE_API_URL as string | undefined) ||
    (v.VITE_API_BASE_URL as string | undefined) ||
    (v.VITE_SIGNALING_URL as string | undefined) ||
    (v.VITE_SOCKET_URL as string | undefined);
  return fromEnv && String(fromEnv).trim() ? String(fromEnv).trim() : '';
};

const resolveMediaUrl = (url: string) => {
  if (!url) return url;
  if (url.startsWith('http') || url.startsWith('data:')) return url;
  const base = getApiBaseUrl();
  if (!base) return url;
  return `${base.replace(/\/$/, '')}${url}`;
};

const formatNewsDate = (timestamp: number, lang: 'en' | 'ru') => {
  const date = new Date(timestamp);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today.getTime() - day.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return lang === 'ru' ? 'Сегодня' : 'Today';
  if (diffDays === 1) return lang === 'ru' ? 'Вчера' : 'Yesterday';
  return date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    year: now.getFullYear() !== date.getFullYear() ? 'numeric' : undefined,
    month: 'short',
    day: 'numeric'
  });
};

export const NewsView: React.FC<NewsViewProps> = ({ lang, currentUser }) => {
  const [posts, setPosts] = useState<NewsPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [editingPost, setEditingPost] = useState<NewsPost | null>(null);
  const isDev = Boolean(currentUser?.isDeveloper);

  const loadPosts = async () => {
    setLoading(true);
    try {
      const data = await backend.getNewsPosts();
      setPosts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('[NewsView] load failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosts();
    const unsub = backend.subscribe('newsUpdated', () => loadPosts());
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  const sortedPosts = useMemo(() => {
    return [...posts].sort((a, b) => {
      const pinA = Boolean(a.pinned);
      const pinB = Boolean(b.pinned);
      if (pinA !== pinB) return pinA ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [posts]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSavePost = async (data: { title: string; body: string; images: string[]; pinned?: boolean; published?: boolean }) => {
    if (!isDev) return;
    try {
      const payload = { ...data, userId: currentUser?.id };
      if (editingPost) {
        await backend.updateNewsPost(editingPost.id, payload);
      } else {
        await backend.createNewsPost(payload);
      }
      setShowCreate(false);
      setEditingPost(null);
    } catch (err) {
      console.error('[NewsView] save failed:', err);
      alert(lang === 'ru' ? 'Не удалось сохранить пост.' : 'Failed to save post.');
    }
  };

  const handleDelete = async (post: NewsPost) => {
    if (!isDev) return;
    if (!window.confirm(lang === 'ru' ? 'Удалить пост?' : 'Delete post?')) return;
    try {
      await backend.deleteNewsPost(post.id, currentUser?.id);
    } catch (err) {
      console.error('[NewsView] delete failed:', err);
      alert(lang === 'ru' ? 'Не удалось удалить пост.' : 'Failed to delete post.');
    }
  };

  const handleTogglePin = async (post: NewsPost) => {
    if (!isDev) return;
    try {
      await backend.updateNewsPost(post.id, { pinned: !post.pinned, userId: currentUser?.id });
    } catch (err) {
      console.error('[NewsView] pin failed:', err);
      alert(lang === 'ru' ? 'Не удалось обновить пост.' : 'Failed to update post.');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-orbit-700/20 overflow-hidden h-full">
      {lightboxUrl && <ImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
      {(showCreate || editingPost) && (
        <NewsPostModal
          lang={lang}
          currentUser={currentUser}
          post={editingPost || undefined}
          onClose={() => { setShowCreate(false); setEditingPost(null); }}
          onSave={handleSavePost}
        />
      )}
      <div className="h-12 border-b border-orbit-700 flex items-center justify-between px-4 bg-orbit-800">
        <div className="flex items-center space-x-2">
          <span className="text-gray-400"><Icons.MessageSquare /></span>
          <span className="font-bold text-white">{lang === 'ru' ? 'Новости разработки' : 'Public News'}</span>
        </div>
        {isDev && (
          <button
            onClick={() => setShowCreate(true)}
            className="px-3 py-1.5 rounded-lg bg-orbit-accent text-white text-xs font-black uppercase tracking-widest shadow-lg hover:bg-orbit-accentHover transition-colors"
          >
            {lang === 'ru' ? 'Создать' : 'Create'}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading ? (
          <div className="text-center text-gray-400 text-sm">{lang === 'ru' ? 'Загрузка...' : 'Loading...'}</div>
        ) : sortedPosts.length === 0 ? (
          <div className="text-center text-gray-500 text-sm">
            {lang === 'ru' ? 'Пока нет новостей.' : 'No news yet.'}
          </div>
        ) : (
          sortedPosts.map((post) => {
            const isExpanded = Boolean(expandedIds[post.id]);
            const isLong = post.body && post.body.length > 260;
            return (
              <div key={post.id} className="bg-orbit-800/80 border border-orbit-700 rounded-2xl p-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-black text-white">{post.title}</h3>
                      {post.pinned && (
                        <span className="text-[10px] font-black uppercase tracking-widest text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-2 py-0.5 rounded-full">
                          {lang === 'ru' ? 'Закреплено' : 'Pinned'}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
                      {post.authorName} - {formatNewsDate(post.createdAt, lang)}
                    </div>
                  </div>
                  {isDev && (
                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => handleTogglePin(post)}
                        className="p-1.5 rounded-lg bg-orbit-900 text-gray-400 hover:text-white hover:bg-orbit-700 transition-colors"
                        title={lang === 'ru' ? 'Закрепить' : 'Pin'}
                      >
                        <Icons.Star />
                      </button>
                      <button
                        onClick={() => setEditingPost(post)}
                        className="p-1.5 rounded-lg bg-orbit-900 text-gray-400 hover:text-white hover:bg-orbit-700 transition-colors"
                        title={lang === 'ru' ? 'Редактировать' : 'Edit'}
                      >
                        <Icons.Settings />
                      </button>
                      <button
                        onClick={() => handleDelete(post)}
                        className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-600 hover:text-white transition-colors"
                        title={lang === 'ru' ? 'Удалить' : 'Delete'}
                      >
                        <Icons.X />
                      </button>
                    </div>
                  )}
                </div>

                {post.body && (
                  <div className={`mt-3 text-sm text-gray-300 whitespace-pre-wrap ${isExpanded ? '' : 'max-h-[120px] overflow-hidden'}`}>
                    {post.body}
                  </div>
                )}
                {isLong && (
                  <button
                    className="mt-2 text-xs text-orbit-accent hover:text-white font-bold"
                    onClick={() => toggleExpanded(post.id)}
                  >
                    {isExpanded ? (lang === 'ru' ? 'Скрыть' : 'Show less') : (lang === 'ru' ? 'Показать полностью' : 'Show more')}
                  </button>
                )}

                {post.images?.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {post.images.map((url, idx) => {
                      const resolved = resolveMediaUrl(url);
                      return (
                        <button
                          key={`${post.id}-${idx}`}
                          className="relative rounded-xl overflow-hidden border border-white/5 shadow-md hover:brightness-110 transition-all"
                          onClick={() => setLightboxUrl(resolved)}
                        >
                          <img src={resolved} alt="news" className="w-full h-full object-cover" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
