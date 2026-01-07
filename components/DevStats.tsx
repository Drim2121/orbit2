import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../services/backend';
import { translations } from '../translations';

type NowStats = {
  onlineNow: number;
  onlineByServer: Record<string, number>;
  onlineByChannel: Record<string, number>;
  voiceNow: Record<string, number>;
  totalVoiceNow: number;
};

type DailyRow = {
  date: string;
  messagesTotal: number;
  voiceSecondsTotal: number;
  joinsTotal: number;
};

type DailyResponse = {
  daily: DailyRow[];
  channels: Array<{ channelId: string; messages: number }>;
};

type SummaryRange = {
  from: string;
  to: string;
  dau: number;
  messagesTotal: number;
  voiceSecondsTotal: number;
  joinsTotal: number;
};

type SummaryResponse = {
  today: SummaryRange | null;
  last7: SummaryRange | null;
  last30: SummaryRange | null;
  sessions?: {
    today: { sessionsStarted: number; sessionsEnded: number; uniqueUsers: number };
    last7: { sessionsStarted: number; sessionsEnded: number; uniqueUsers: number };
    last30: { sessionsStarted: number; sessionsEnded: number; uniqueUsers: number };
  };
  registrations?: {
    today: { registrations: number };
    last7: { registrations: number };
    last30: { registrations: number };
  };
};

type OnlineUser = {
  userId: string;
  username: string;
  connections: number;
  firstSeenTs: number;
  lastSeenTs: number;
};

type MetricsNow = {
  ts: number;
  uptime: number;
  cpuPercent: number;
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number };
  system: { load1: number; load5: number; load15: number; totalmem: number; freemem: number };
};

type MetricsHistoryRow = {
  bucket: number;
  avg_rss: number;
  max_rss: number;
  avg_cpu_percent: number;
  max_cpu_percent: number;
  avg_load1: number;
  max_load1: number;
  samples: number;
};

type DevEvent = {
  id: number;
  type: string;
  ts: number;
  userId: string;
  username: string;
  serverId?: string | null;
  meta?: string | null;
};

const formatSeconds = (seconds: number) => `${(seconds / 3600).toFixed(2)}h`;
const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
const formatRelative = (ts: number) => {
  const delta = Math.max(0, Date.now() - ts);
  if (delta < 1000) return 'now';
  if (delta < 60000) return `${Math.floor(delta / 1000)}s`;
  if (delta < 3600000) return `${Math.floor(delta / 60000)}m`;
  if (delta < 86400000) return `${Math.floor(delta / 3600000)}h`;
  return `${Math.floor(delta / 86400000)}d`;
};

export const DevStats: React.FC<{ lang?: 'ru' | 'en' }> = ({ lang = 'ru' }) => {
  const [now, setNow] = useState<NowStats | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [daily, setDaily] = useState<DailyResponse | null>(null);
  const [sessionsDaily, setSessionsDaily] = useState<Array<{ day: string; sessionsStarted: number; sessionsEnded: number; uniqueUsers: number }>>([]);
  const [registrationsDaily, setRegistrationsDaily] = useState<Array<{ day: string; registrations: number }>>([]);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [metricsNow, setMetricsNow] = useState<MetricsNow | null>(null);
  const [metricsHistory, setMetricsHistory] = useState<MetricsHistoryRow[]>([]);
  const [events, setEvents] = useState<DevEvent[]>([]);
  const [eventTypes, setEventTypes] = useState({ register: true, session_start: true, session_end: true });
  const [eventRangeDays, setEventRangeDays] = useState<1 | 7 | 30>(7);
  const [eventsLive, setEventsLive] = useState(true);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsLoadingMore, setEventsLoadingMore] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [loadingDaily, setLoadingDaily] = useState(false);
  const t = translations[lang].devStats;

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const from7 = useMemo(() => new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), []);
  const from30 = useMemo(() => new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), []);
  const eventRange = useMemo(() => {
    const from = new Date(Date.now() - (eventRangeDays - 1) * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    return { from, to: today };
  }, [eventRangeDays, today]);
  const eventTypesList = useMemo(
    () => Object.entries(eventTypes).filter(([, enabled]) => enabled).map(([key]) => key),
    [eventTypes]
  );

  const eventIdsRef = useRef(new Set<number>());
  const eventLastTsRef = useRef(0);
  const eventListRef = useRef<HTMLDivElement | null>(null);
  const pendingEventScrollAdjustRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const loadNow = async () => {
      try {
        const [data, online] = await Promise.all([
          (backend as any).getDevStatsNow(),
          (backend as any).getDevStatsOnline(500)
        ]);
        if (alive) {
          setNow(data);
          setOnlineUsers(Array.isArray(online?.users) ? online.users : []);
          setOnlineError(null);
        }
      } catch (err: any) {
        if (!alive) return;
        const message = err?.message || t.error;
        if (message === 'HTTP_404') {
          setError(t.disabled);
          setOnlineError(t.disabled);
        } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
          setError(t.unauthorized);
          setOnlineError(t.unauthorized);
        } else {
          setError(message);
          setOnlineError(message);
        }
      }
    };
    loadNow();
    const timer = window.setInterval(loadNow, 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [t]);

  useEffect(() => {
    let alive = true;
    const loadSummary = async () => {
      try {
        const summaryData = await (backend as any).getDevStatsSummary();
        if (alive) setSummary(summaryData);
      } catch (err: any) {
        if (!alive) return;
        const message = err?.message || t.error;
        if (message === 'HTTP_404') {
          setError(t.disabled);
        } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
          setError(t.unauthorized);
        } else {
          setError(message);
        }
      }
    };
    loadSummary();
    const timer = window.setInterval(loadSummary, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [t]);

  useEffect(() => {
    let alive = true;
    const loadMetricsNow = async () => {
      try {
        const data = await (backend as any).getDevStatsMetricsNow();
        if (alive) {
          setMetricsNow(data?.metrics || null);
          setMetricsError(null);
        }
      } catch (err: any) {
        if (!alive) return;
        const message = err?.message || t.error;
        if (message === 'HTTP_404') {
          setMetricsError(t.disabled);
        } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
          setMetricsError(t.unauthorized);
        } else {
          setMetricsError(message);
        }
      }
    };
    loadMetricsNow();
    const timer = window.setInterval(loadMetricsNow, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [t]);

  const refreshDaily = async () => {
    setLoadingDaily(true);
    try {
      const data = await (backend as any).getDevStatsDaily(from7, today);
      setDaily(data);
      const sessionsData = await (backend as any).getDevStatsSessionsDaily(from30, today);
      setSessionsDaily(Array.isArray(sessionsData?.daily) ? sessionsData.daily : []);
      const registrationsData = await (backend as any).getDevStatsRegistrationsDaily(from30, today);
      setRegistrationsDaily(Array.isArray(registrationsData?.daily) ? registrationsData.daily : []);
      const metricsData = await (backend as any).getDevStatsMetricsHistory(from30, today);
      setMetricsHistory(Array.isArray(metricsData?.history) ? metricsData.history : []);
      const summaryData = await (backend as any).getDevStatsSummary();
      setSummary(summaryData);
    } catch (err: any) {
      const message = err?.message || t.error;
      if (message === 'HTTP_404') {
        setError(t.disabled);
      } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
        setError(t.unauthorized);
      } else {
        setError(message);
      }
    } finally {
      setLoadingDaily(false);
    }
  };

  useEffect(() => {
    refreshDaily();
  }, []);

  useLayoutEffect(() => {
    const pending = pendingEventScrollAdjustRef.current;
    if (!pending) return;
    const el = eventListRef.current;
    if (!el) return;
    const nextHeight = el.scrollHeight;
    el.scrollTop = pending.prevTop + (nextHeight - pending.prevHeight);
    pendingEventScrollAdjustRef.current = null;
  }, [events]);

  const formatEventTime = (ts: number) => new Date(ts).toLocaleString();

  const resolveEventTypeLabel = (type: string) => {
    if (type === 'register') return t.eventTypeRegister;
    if (type === 'session_start') return t.eventTypeSessionStart;
    if (type === 'session_end') return t.eventTypeSessionEnd;
    return type;
  };

  const mergeEvents = (incoming: DevEvent[], mode: 'replace' | 'prepend' | 'append') => {
    if (!Array.isArray(incoming)) return;
    setEvents((prev) => {
      const base = mode === 'replace' ? [] : prev.slice();
      incoming.forEach((item) => {
        if (!item?.id || eventIdsRef.current.has(item.id)) return;
        eventIdsRef.current.add(item.id);
        base.push(item);
        eventLastTsRef.current = Math.max(eventLastTsRef.current, item.ts || 0);
      });
      if (mode === 'prepend') {
        base.sort((a, b) => b.ts - a.ts);
      }
      return base;
    });
  };

  const refreshEvents = async () => {
    setEventsLoading(true);
    setEventsError(null);
    eventIdsRef.current.clear();
    eventLastTsRef.current = 0;
    try {
      const payload = await (backend as any).getDevStatsEvents({
        types: eventTypesList,
        from: eventRange.from,
        to: eventRange.to,
        limit: 200
      });
      const items = Array.isArray(payload?.events) ? payload.events : [];
      mergeEvents(items, 'replace');
    } catch (err: any) {
      const message = err?.message || t.error;
      if (message === 'HTTP_404') {
        setEventsError(t.disabled);
      } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
        setEventsError(t.unauthorized);
      } else {
        setEventsError(message);
      }
    } finally {
      setEventsLoading(false);
    }
  };

  const loadMoreEvents = async () => {
    if (eventsLoadingMore || events.length === 0) return;
    const last = events[events.length - 1];
    if (!last?.ts) return;
    setEventsLoadingMore(true);
    try {
      const payload = await (backend as any).getDevStatsEvents({
        types: eventTypesList,
        from: eventRange.from,
        to: eventRange.to,
        limit: 200,
        beforeTs: last.ts
      });
      const items = Array.isArray(payload?.events) ? payload.events : [];
      mergeEvents(items, 'append');
    } catch (err: any) {
      const message = err?.message || t.error;
      if (message === 'HTTP_404') {
        setEventsError(t.disabled);
      } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
        setEventsError(t.unauthorized);
      } else {
        setEventsError(message);
      }
    } finally {
      setEventsLoadingMore(false);
    }
  };

  useEffect(() => {
    refreshEvents();
  }, [eventRange.from, eventRange.to, eventTypesList.join('|')]);

  useEffect(() => {
    if (!eventsLive) return;
    let alive = true;
    const poll = async () => {
      if (!alive) return;
      const afterTs = eventLastTsRef.current;
      try {
        const payload = await (backend as any).getDevStatsEventsLive({
          types: eventTypesList,
          afterTs,
          limit: 200
        });
        const items = Array.isArray(payload?.events) ? payload.events : [];
        if (items.length > 0) {
          const el = eventListRef.current;
          if (el) {
            pendingEventScrollAdjustRef.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop };
          }
          mergeEvents(items, 'prepend');
        }
      } catch (err: any) {
        const message = err?.message || t.error;
        if (message === 'HTTP_404') {
          setEventsError(t.disabled);
        } else if (message === 'HTTP_401' || message === 'UNAUTHORIZED') {
          setEventsError(t.unauthorized);
        } else {
          setEventsError(message);
        }
      }
    };
    const timer = window.setInterval(poll, 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [eventsLive, eventTypesList.join('|'), t]);

  return (
    <div className="flex-1 p-6 overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-black text-white">{t.title}</h2>
            <p className="text-xs text-gray-400">{t.subtitle}</p>
          </div>
          <button
            onClick={refreshDaily}
            className="px-3 py-1 rounded-full bg-orbit-accent text-white text-[11px] font-black uppercase tracking-widest"
            disabled={loadingDaily}
          >
            {loadingDaily ? t.loading : t.refresh}
          </button>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-4 py-2 rounded-xl">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-1">{t.onlineNow}</div>
            <div className="text-2xl font-black text-white">{now?.onlineNow ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-1">{t.voiceNow}</div>
            <div className="text-2xl font-black text-white">{now?.totalVoiceNow ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-1">{t.channelsOnline}</div>
            <div className="text-2xl font-black text-white">{Object.keys(now?.onlineByChannel || {}).length}</div>
          </div>
        </div>

        <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs text-gray-400">{t.onlineNowTitle}</div>
            <div className="text-xs text-gray-400">{t.onlineNowUsersCount}: {onlineUsers.length}</div>
          </div>
          {onlineError && (
            <div className="text-xs text-red-300">{onlineError}</div>
          )}
          {!onlineError && onlineUsers.length === 0 && (
            <div className="text-xs text-gray-500">{t.noOnlineUsers}</div>
          )}
          {!onlineError && onlineUsers.length > 0 && (
            <div className="border border-orbit-700 rounded-xl overflow-hidden">
              <div className="grid grid-cols-[1fr_90px_140px_140px] gap-2 px-3 py-2 text-[10px] uppercase tracking-widest text-gray-500 border-b border-orbit-700">
                <span>{t.onlineUserName}</span>
                <span>{t.connections}</span>
                <span>{t.onlineSince}</span>
                <span>{t.lastActive}</span>
              </div>
              <div className="max-h-[260px] overflow-y-auto">
                {onlineUsers.map((user) => (
                  <div key={user.userId} className="grid grid-cols-[1fr_90px_140px_140px] gap-2 px-3 py-2 text-xs text-gray-300 border-b border-orbit-700/40">
                    <span className="truncate">
                      {user.username || user.userId}
                      <span className="ml-2 text-[10px] text-gray-500">{user.userId}</span>
                    </span>
                    <span>{user.connections}</span>
                    <span>{new Date(user.firstSeenTs).toLocaleTimeString()}</span>
                    <span>{formatRelative(user.lastSeenTs)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4 space-y-3">
          <div className="text-xs text-gray-400">{t.metricsTitle}</div>
          {metricsError && (
            <div className="text-xs text-red-300">{metricsError}</div>
          )}
          {!metricsError && metricsNow && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-gray-300">
              <div className="space-y-1">
                <div>{t.metricsRss}: <span className="text-white font-bold">{formatMb(metricsNow.memory.rss)}</span></div>
                <div>{t.metricsHeap}: <span className="text-white font-bold">{formatMb(metricsNow.memory.heapUsed)}</span></div>
                <div>{t.metricsHeapTotal}: <span className="text-white font-bold">{formatMb(metricsNow.memory.heapTotal)}</span></div>
                <div>{t.metricsExternal}: <span className="text-white font-bold">{formatMb(metricsNow.memory.external)}</span></div>
              </div>
              <div className="space-y-1">
                <div>{t.metricsCpu}: <span className="text-white font-bold">{metricsNow.cpuPercent.toFixed(1)}%</span></div>
                <div>{t.metricsLoad1}: <span className="text-white font-bold">{metricsNow.system.load1.toFixed(2)}</span></div>
                <div>{t.metricsUptime}: <span className="text-white font-bold">{Math.floor(metricsNow.uptime)}s</span></div>
              </div>
              <div className="space-y-1">
                <div>{t.metricsRam}: <span className="text-white font-bold">{formatMb(metricsNow.system.freemem)} / {formatMb(metricsNow.system.totalmem)}</span></div>
                <div>{t.metricsUpdated}: <span className="text-white font-bold">{new Date(metricsNow.ts).toLocaleTimeString()}</span></div>
              </div>
            </div>
          )}
          {!metricsError && !metricsNow && (
            <div className="text-xs text-gray-500">{t.noData}</div>
          )}
          <div className="border border-orbit-700 rounded-xl overflow-hidden">
            <div className="grid grid-cols-[120px_110px_110px_110px_110px] gap-2 px-3 py-2 text-[10px] uppercase tracking-widest text-gray-500 border-b border-orbit-700">
              <span>{t.metricsBucket}</span>
              <span>{t.metricsAvgRss}</span>
              <span>{t.metricsMaxRss}</span>
              <span>{t.metricsAvgCpu}</span>
              <span>{t.metricsAvgLoad1}</span>
            </div>
            <div className="max-h-[260px] overflow-y-auto">
              {metricsHistory.map((row) => (
                <div key={row.bucket} className="grid grid-cols-[120px_110px_110px_110px_110px] gap-2 px-3 py-2 text-xs text-gray-300 border-b border-orbit-700/40">
                  <span className="text-gray-400">{new Date(row.bucket).toLocaleTimeString()}</span>
                  <span>{formatMb(row.avg_rss)}</span>
                  <span>{formatMb(row.max_rss)}</span>
                  <span>{row.avg_cpu_percent.toFixed(1)}%</span>
                  <span>{row.avg_load1.toFixed(2)}</span>
                </div>
              ))}
              {metricsHistory.length === 0 && (
                <div className="px-3 py-3 text-xs text-gray-500">{t.noData}</div>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {summary?.today && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.today}</div>
              <div className="text-sm text-gray-300">{t.dau}: <span className="text-white font-bold">{summary.today.dau}</span></div>
              <div className="text-sm text-gray-300">{t.messages}: <span className="text-white font-bold">{summary.today.messagesTotal}</span></div>
              <div className="text-sm text-gray-300">{t.voice}: <span className="text-white font-bold">{formatSeconds(summary.today.voiceSecondsTotal)}</span></div>
            </div>
          )}
          {summary?.last7 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.last7}</div>
              <div className="text-sm text-gray-300">{t.dau}: <span className="text-white font-bold">{summary.last7.dau}</span></div>
              <div className="text-sm text-gray-300">{t.messages}: <span className="text-white font-bold">{summary.last7.messagesTotal}</span></div>
              <div className="text-sm text-gray-300">{t.voice}: <span className="text-white font-bold">{formatSeconds(summary.last7.voiceSecondsTotal)}</span></div>
            </div>
          )}
          {summary?.last30 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.last30}</div>
              <div className="text-sm text-gray-300">{t.dau}: <span className="text-white font-bold">{summary.last30.dau}</span></div>
              <div className="text-sm text-gray-300">{t.messages}: <span className="text-white font-bold">{summary.last30.messagesTotal}</span></div>
              <div className="text-sm text-gray-300">{t.voice}: <span className="text-white font-bold">{formatSeconds(summary.last30.voiceSecondsTotal)}</span></div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {summary?.sessions?.today && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.sessions} · {t.today}</div>
              <div className="text-sm text-gray-300">{t.sessionsStarted}: <span className="text-white font-bold">{summary.sessions.today.sessionsStarted}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsEnded}: <span className="text-white font-bold">{summary.sessions.today.sessionsEnded}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsUnique}: <span className="text-white font-bold">{summary.sessions.today.uniqueUsers}</span></div>
            </div>
          )}
          {summary?.sessions?.last7 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.sessions} · {t.last7}</div>
              <div className="text-sm text-gray-300">{t.sessionsStarted}: <span className="text-white font-bold">{summary.sessions.last7.sessionsStarted}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsEnded}: <span className="text-white font-bold">{summary.sessions.last7.sessionsEnded}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsUnique}: <span className="text-white font-bold">{summary.sessions.last7.uniqueUsers}</span></div>
            </div>
          )}
          {summary?.sessions?.last30 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.sessions} · {t.last30}</div>
              <div className="text-sm text-gray-300">{t.sessionsStarted}: <span className="text-white font-bold">{summary.sessions.last30.sessionsStarted}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsEnded}: <span className="text-white font-bold">{summary.sessions.last30.sessionsEnded}</span></div>
              <div className="text-sm text-gray-300">{t.sessionsUnique}: <span className="text-white font-bold">{summary.sessions.last30.uniqueUsers}</span></div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {summary?.registrations?.today && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.registrations} · {t.today}</div>
              <div className="text-sm text-gray-300">{t.registrations}: <span className="text-white font-bold">{summary.registrations.today.registrations}</span></div>
            </div>
          )}
          {summary?.registrations?.last7 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.registrations} · {t.last7}</div>
              <div className="text-sm text-gray-300">{t.registrations}: <span className="text-white font-bold">{summary.registrations.last7.registrations}</span></div>
            </div>
          )}
          {summary?.registrations?.last30 && (
            <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
              <div className="text-xs text-gray-400 mb-2">{t.registrations} · {t.last30}</div>
              <div className="text-sm text-gray-300">{t.registrations}: <span className="text-white font-bold">{summary.registrations.last30.registrations}</span></div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-2">{t.daily}</div>
            <div className="space-y-2">
              {(daily?.daily || []).map((row) => (
                <div key={row.date} className="flex items-center justify-between text-xs text-gray-300">
                  <span>{row.date}</span>
                  <span>{t.messagesShort}:{row.messagesTotal} {t.voiceShort}:{formatSeconds(row.voiceSecondsTotal)} {t.joinsShort}:{row.joinsTotal}</span>
                </div>
              ))}
              {(!daily || daily.daily.length === 0) && <div className="text-xs text-gray-500">{t.noData}</div>}
            </div>
          </div>
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-2">{t.topChannels}</div>
            <div className="space-y-2">
              {(daily?.channels || []).map((row) => (
                <div key={row.channelId} className="flex items-center justify-between text-xs text-gray-300">
                  <span className="truncate max-w-[70%]">{row.channelId}</span>
                  <span>{row.messages}</span>
                </div>
              ))}
              {(!daily || daily.channels.length === 0) && <div className="text-xs text-gray-500">{t.noData}</div>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-2">{t.dailySessions}</div>
            <div className="space-y-2">
              {sessionsDaily.map((row) => (
                <div key={row.day} className="flex items-center justify-between text-xs text-gray-300">
                  <span>{row.day}</span>
                  <span>{t.sessionsStarted}:{row.sessionsStarted} {t.sessionsEnded}:{row.sessionsEnded} {t.sessionsUnique}:{row.uniqueUsers}</span>
                </div>
              ))}
              {sessionsDaily.length === 0 && <div className="text-xs text-gray-500">{t.noData}</div>}
            </div>
          </div>
          <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4">
            <div className="text-xs text-gray-400 mb-2">{t.dailyRegistrations}</div>
            <div className="space-y-2">
              {registrationsDaily.map((row) => (
                <div key={row.day} className="flex items-center justify-between text-xs text-gray-300">
                  <span>{row.day}</span>
                  <span>{row.registrations}</span>
                </div>
              ))}
              {registrationsDaily.length === 0 && <div className="text-xs text-gray-500">{t.noData}</div>}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-orbit-700 bg-orbit-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-gray-400">{t.eventsTitle}</div>
            <div className="flex items-center gap-2">
              <button
                onClick={refreshEvents}
                className="px-3 py-1 rounded-full border border-orbit-700 text-[11px] text-white font-black uppercase tracking-widest"
                disabled={eventsLoading}
              >
                {eventsLoading ? t.loading : t.refresh}
              </button>
              <button
                onClick={loadMoreEvents}
                className="px-3 py-1 rounded-full border border-orbit-700 text-[11px] text-white font-black uppercase tracking-widest"
                disabled={eventsLoadingMore || events.length === 0}
              >
                {eventsLoadingMore ? t.loading : t.eventsLoadMore}
              </button>
              <button
                onClick={() => setEventsLive((prev) => !prev)}
                className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${
                  eventsLive ? 'bg-orbit-accent text-white' : 'border border-orbit-700 text-white'
                }`}
              >
                {t.eventsLive}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300">
            <span className="text-gray-400">{t.eventsFilters}</span>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={eventTypes.register}
                onChange={() => setEventTypes((prev) => ({ ...prev, register: !prev.register }))}
              />
              {t.eventTypeRegister}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={eventTypes.session_start}
                onChange={() => setEventTypes((prev) => ({ ...prev, session_start: !prev.session_start }))}
              />
              {t.eventTypeSessionStart}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={eventTypes.session_end}
                onChange={() => setEventTypes((prev) => ({ ...prev, session_end: !prev.session_end }))}
              />
              {t.eventTypeSessionEnd}
            </label>
            <div className="ml-auto flex items-center gap-2 text-xs text-gray-400">
              <span>{t.eventsRange}</span>
              {[1, 7, 30].map((days) => (
                <button
                  key={days}
                  onClick={() => setEventRangeDays(days as 1 | 7 | 30)}
                  className={`px-2 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${
                    eventRangeDays === days ? 'bg-orbit-accent text-white' : 'border border-orbit-700 text-white'
                  }`}
                >
                  {days}
                </button>
              ))}
            </div>
          </div>

          <div className="text-[11px] text-gray-500">
            {t.from} {eventRange.from} {t.to} {eventRange.to}
          </div>

          {eventsError && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3 py-2 rounded-xl">
              {eventsError}
            </div>
          )}

          <div className="border border-orbit-700 rounded-xl overflow-hidden">
            <div className="grid grid-cols-[150px_140px_1fr] gap-2 px-3 py-2 text-[10px] uppercase tracking-widest text-gray-500 border-b border-orbit-700">
              <span>{t.eventsTableTime}</span>
              <span>{t.eventsTableType}</span>
              <span>{t.eventsTableUser}</span>
            </div>
            <div ref={eventListRef} className="max-h-[360px] overflow-y-auto">
              {events.map((event) => (
                <div key={event.id} className="grid grid-cols-[150px_140px_1fr] gap-2 px-3 py-2 text-xs text-gray-300 border-b border-orbit-700/40">
                  <span className="text-gray-400">{formatEventTime(event.ts)}</span>
                  <span>{resolveEventTypeLabel(event.type)}</span>
                  <span className="truncate">{event.username || event.userId}</span>
                </div>
              ))}
              {!eventsLoading && events.length === 0 && (
                <div className="px-3 py-3 text-xs text-gray-500">{t.noData}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
