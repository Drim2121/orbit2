import React, { useEffect, useMemo, useState } from 'react';
import { backend } from '../services/backend';
import { User } from '../types';
import { Icons } from './Icons';
import { translations } from '../translations';

type FeedbackType = 'bug' | 'feature';
type FeedbackStatus = 'new' | 'accepted' | 'in_progress' | 'rejected';

type FeedbackItem = {
  id: string;
  type: FeedbackType;
  status: FeedbackStatus;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  createdAt: number;
  updatedAt: number;
};

interface FeedbackBoardProps {
  lang: 'en' | 'ru';
  currentUser: User | null;
}

const STATUS_ORDER: FeedbackStatus[] = ['new', 'accepted', 'in_progress', 'rejected'];

const statusColor = (status: FeedbackStatus) => {
  switch (status) {
    case 'accepted':
      return 'bg-green-500';
    case 'in_progress':
      return 'bg-yellow-400';
    case 'rejected':
      return 'bg-red-500';
    default:
      return 'bg-gray-500';
  }
};

const getStatusLabel = (t: any, status: FeedbackStatus, type: FeedbackType) => {
  if (status === 'new') return t.statusNew;
  if (status === 'accepted') return t.statusAccepted;
  if (status === 'in_progress') return t.statusInProgress;
  if (status === 'rejected') return type === 'bug' ? t.statusRejectedBug : t.statusRejectedFeature;
  return status;
};

const formatDate = (ts: number) => new Date(ts).toLocaleString();

export const FeedbackBoard: React.FC<FeedbackBoardProps> = ({ lang, currentUser }) => {
  const t = translations[lang].feedback;
  const isDev = Boolean(currentUser?.isDeveloper);

  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | FeedbackType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [sort, setSort] = useState<'new' | 'old'>('new');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [formType, setFormType] = useState<FeedbackType>('bug');
  const [formTitle, setFormTitle] = useState('');
  const [formBody, setFormBody] = useState('');
  const [saving, setSaving] = useState(false);
  const limit = 10;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadFeedback = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await (backend as any).listFeedback({
        type: typeFilter === 'all' ? null : typeFilter,
        status: statusFilter === 'all' ? null : statusFilter,
        q: searchQuery || null,
        limit,
        offset: page * limit,
        sort
      });
      setItems(Array.isArray(data?.items) ? data.items : []);
      setTotal(Number(data?.total || 0));
    } catch (err: any) {
      console.error('[FeedbackBoard] load failed:', err);
      setError(err?.message || t.error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeedback();
  }, [typeFilter, statusFilter, sort, searchQuery, page]);

  useEffect(() => {
    const unsub = backend.subscribe('feedbackUpdated', () => {
      loadFeedback();
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [typeFilter, statusFilter, sort, searchQuery, page]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / limit)), [total]);

  const handleCreate = async () => {
    if (!currentUser) return;
    const title = formTitle.trim();
    const body = formBody.trim();
    if (title.length < 2 || title.length > 80) {
      alert(t.invalidTitle);
      return;
    }
    if (body.length < 2 || body.length > 2000) {
      alert(t.invalidBody);
      return;
    }
    setSaving(true);
    try {
      await (backend as any).createFeedback({
        userId: currentUser.id,
        type: formType,
        title,
        body
      });
      setShowCreate(false);
      setFormTitle('');
      setFormBody('');
    } catch (err: any) {
      console.error('[FeedbackBoard] create failed:', err);
      alert(t.createError);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (item: FeedbackItem, status: FeedbackStatus) => {
    if (!isDev || !currentUser) return;
    const prev = item.status;
    setItems((prevItems) => prevItems.map((it) => (it.id === item.id ? { ...it, status } : it)));
    try {
      await (backend as any).updateFeedbackStatus(item.id, { userId: currentUser.id, status });
    } catch (err) {
      setItems((prevItems) => prevItems.map((it) => (it.id === item.id ? { ...it, status: prev } : it)));
      alert(t.statusError);
    }
  };

  const handleDelete = async (item: FeedbackItem) => {
    if (!isDev || !currentUser) return;
    if (!window.confirm(t.confirmDelete)) return;
    try {
      await (backend as any).deleteFeedback(item.id, { userId: currentUser.id });
    } catch (err) {
      alert(t.deleteError);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-orbit-700/20 overflow-hidden h-full">
      {showCreate && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="relative w-full max-w-xl bg-orbit-800 rounded-2xl shadow-2xl border border-white/10 p-6">
            <button
              onClick={() => setShowCreate(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
              title={t.close}
            >
              <Icons.X />
            </button>
            <h3 className="text-lg font-black text-white mb-4">{t.createTitle}</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">{t.type}</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as FeedbackType)}
                  className="w-full bg-orbit-900 text-white px-3 py-2 rounded-lg border border-orbit-700"
                >
                  <option value="bug">{t.typeBug}</option>
                  <option value="feature">{t.typeFeature}</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">{t.title}</label>
                <input
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full bg-orbit-900 text-white px-3 py-2 rounded-lg border border-orbit-700"
                  maxLength={80}
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">{t.body}</label>
                <textarea
                  value={formBody}
                  onChange={(e) => setFormBody(e.target.value)}
                  className="w-full h-32 bg-orbit-900 text-white px-3 py-2 rounded-lg border border-orbit-700 resize-none"
                  maxLength={2000}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-orbit-700 text-xs font-bold text-gray-300"
                >
                  {t.cancel}
                </button>
                <button
                  onClick={handleCreate}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-orbit-accent text-white text-xs font-black uppercase tracking-widest"
                >
                  {saving ? t.saving : t.create}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="h-12 border-b border-orbit-700 flex items-center justify-between px-4 bg-orbit-800">
        <div className="flex items-center space-x-2">
          <span className="text-orbit-accent"><Icons.MessageSquare /></span>
          <span className="font-bold text-white">{t.titleBoard}</span>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="px-3 py-1.5 rounded-lg bg-orbit-accent text-white text-xs font-black uppercase tracking-widest shadow-lg hover:bg-orbit-accentHover transition-colors"
        >
          {t.create}
        </button>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto">
        <div className="flex flex-wrap gap-3 items-center">
          <select
            value={typeFilter}
            onChange={(e) => { setTypeFilter(e.target.value as any); setPage(0); }}
            className="bg-orbit-900 text-white text-xs px-3 py-2 rounded-lg border border-orbit-700"
          >
            <option value="all">{t.filterAllTypes}</option>
            <option value="bug">{t.typeBug}</option>
            <option value="feature">{t.typeFeature}</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as any); setPage(0); }}
            className="bg-orbit-900 text-white text-xs px-3 py-2 rounded-lg border border-orbit-700"
          >
            <option value="all">{t.filterAllStatuses}</option>
            <option value="new">{t.statusNew}</option>
            <option value="accepted">{t.statusAccepted}</option>
            <option value="in_progress">{t.statusInProgress}</option>
            <option value="rejected">{t.statusRejected}</option>
          </select>
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="flex-1 min-w-[180px] bg-orbit-900 text-white text-xs px-3 py-2 rounded-lg border border-orbit-700"
          />
          <select
            value={sort}
            onChange={(e) => { setSort(e.target.value as 'new' | 'old'); setPage(0); }}
            className="bg-orbit-900 text-white text-xs px-3 py-2 rounded-lg border border-orbit-700"
          >
            <option value="new">{t.sortNew}</option>
            <option value="old">{t.sortOld}</option>
          </select>
        </div>

        {error && (
          <div className="text-red-300 text-xs">{error}</div>
        )}

        {loading ? (
          <div className="text-center text-gray-400 text-sm">{t.loading}</div>
        ) : items.length === 0 ? (
          <div className="text-center text-gray-500 text-sm">{t.noItems}</div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => (
              <div key={item.id} className="bg-orbit-800/80 border border-orbit-700 rounded-2xl p-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-black text-white">{item.title}</h3>
                      <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${item.type === 'bug' ? 'bg-red-500/10 text-red-300 border border-red-500/20' : 'bg-blue-500/10 text-blue-300 border border-blue-500/20'}`}>
                        {item.type === 'bug' ? t.typeBug : t.typeFeature}
                      </span>
                    </div>
                    <div className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
                      {item.authorName} - {formatDate(item.createdAt)}
                    </div>
                  </div>
                  {isDev && (
                    <button
                      onClick={() => handleDelete(item)}
                      className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-600 hover:text-white transition-colors"
                      title={t.delete}
                    >
                      <Icons.X />
                    </button>
                  )}
                </div>

                <div className="mt-3 text-sm text-gray-300 whitespace-pre-wrap">{item.body}</div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">{t.status}</span>
                    <div className="flex items-center gap-1">
                      {STATUS_ORDER.map((status) => (
                        <button
                          key={status}
                          onClick={() => handleStatusChange(item, status)}
                          disabled={!isDev}
                          className={`w-3 h-3 rounded-full ${statusColor(status)} ${item.status === status ? 'ring-2 ring-white/60' : 'opacity-60'} ${isDev ? 'cursor-pointer' : 'cursor-default'}`}
                          title={getStatusLabel(t, status, item.type)}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-gray-300">{getStatusLabel(t, item.status, item.type)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative w-7 h-7 rounded-full overflow-hidden border border-white/5 bg-orbit-900">
                      {item.authorAvatarUrl ? (
                        <img src={item.authorAvatarUrl} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-400">
                          {item.authorName?.slice(0, 1)?.toUpperCase() || '?'}
                        </div>
                      )}
                    </div>
                    <span className="text-xs text-gray-400">{item.authorName}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-gray-400">
          <span>{t.page} {page + 1} / {totalPages}</span>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-3 py-1 rounded-lg border border-orbit-700"
              disabled={page === 0}
            >
              {t.prev}
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-3 py-1 rounded-lg border border-orbit-700"
              disabled={page >= totalPages - 1}
            >
              {t.next}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
