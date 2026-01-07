
import React, { useState, useRef, useEffect } from 'react';
import { Channel, ChannelType, Server, User } from '../types';
import { Icons } from './Icons';
import { translations } from '../translations';
import { backend } from '../services/backend';

interface ChannelListProps {
  lang: 'en' | 'ru';
  server: Server;
  activeChannelId: string | null;
  onSelectChannel: (channel: Channel) => void;
  onAddChannel: (type: ChannelType) => void;
  onEditChannel: (channel: Channel) => void;
  onEditServer: () => void;
  onInvitePeople: () => void;
}

const VoiceChannelTimer: React.FC<{ channelId: string }> = ({ channelId }) => {
  const [elapsed, setElapsed] = useState<string>('');
  
  useEffect(() => {
    const update = () => {
      const start = backend.getVoiceSessionStart(channelId);
      if (!start) {
        setElapsed('');
        return;
      }
      const diff = Math.floor((Date.now() - start) / 1000);
      const m = Math.floor(diff / 60);
      const s = diff % 60;
      setElapsed(`${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
    };
    
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [channelId]);

  if (!elapsed) return null;
  
  return (
    <span className="ml-auto text-[10px] font-mono text-green-500/80 bg-green-500/10 px-1 rounded border border-green-500/20 animate-pulse">
      {elapsed}
    </span>
  );
};

const VoiceChannelParticipants: React.FC<{ channelId: string; lang: 'en' | 'ru' }> = ({ channelId, lang }) => {
  const [participants, setParticipants] = useState<User[]>(backend.getVoiceParticipants(channelId));
  const [voiceCount, setVoiceCount] = useState<number>(() => {
    const count = (backend as any).getVoiceCount?.(channelId);
    return Number.isFinite(count) ? count : backend.getVoiceParticipants(channelId).length;
  });

  useEffect(() => {
    const updateParticipants = (payload?: any) => {
      if (payload?.channelId && payload.channelId !== channelId) return;
      setParticipants(backend.getVoiceParticipants(channelId));
      const count = (backend as any).getVoiceCount?.(channelId);
      setVoiceCount(Number.isFinite(count) ? count : backend.getVoiceParticipants(channelId).length);
    };

    const unsubVoice = backend.subscribe('voiceUpdated', updateParticipants);
    const unsubServers = backend.subscribe('serversUpdated', updateParticipants);
    updateParticipants();
    return () => {
      unsubVoice();
      unsubServers();
    };
  }, [channelId]);

  if (participants.length === 0 && voiceCount === 0) return null;

  return (
    <div className="ml-8 mt-1 space-y-0.5 animate-in fade-in duration-200">
      {participants.length === 0 && voiceCount > 0 ? (
        <div className="text-[10px] text-gray-500 font-bold uppercase tracking-widest px-2">
          {voiceCount} {lang === 'ru' ? 'участн.' : 'users'}
        </div>
      ) : (
        participants.map(p => (
          <div key={p.id} className="flex items-center space-x-2 py-1 group/member">
            <img src={p.avatarUrl} className="w-5 h-5 rounded-full object-cover border border-white/10 shrink-0" alt={p.username} />
            <span className="text-xs font-bold text-gray-500 group-hover/member:text-gray-300 truncate">{p.settings?.nickname || p.username}</span>
          </div>
        ))
      )}
    </div>
  );
};

export const ChannelList: React.FC<ChannelListProps> = ({ 
  lang,
  server, 
  activeChannelId, 
  onSelectChannel, 
  onAddChannel,
  onEditChannel,
  onEditServer,
  onInvitePeople
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const t = translations[lang];

  const textChannels = server.channels.filter(c => c.type === ChannelType.TEXT);
  const voiceChannels = server.channels.filter(c => c.type === ChannelType.VOICE);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="relative h-12 border-b border-orbit-700 flex items-center px-4 font-bold text-white shadow-sm hover:bg-orbit-700/30 transition-colors cursor-pointer justify-between group" onClick={() => setShowDropdown(!showDropdown)}>
        <span className="truncate">{server.name}</span>
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`text-gray-400 group-hover:text-white transition-transform ${showDropdown ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
        
        {showDropdown && (
          <div ref={dropdownRef} className="absolute top-[48px] left-2 right-2 bg-orbit-900 border border-orbit-700 rounded-lg shadow-2xl z-50 p-2 space-y-1 animate-in slide-in-from-top-2 duration-150">
            <button 
              onClick={(e) => { e.stopPropagation(); setShowDropdown(false); onInvitePeople(); }}
              className="w-full text-left px-3 py-2 rounded text-orbit-accent hover:bg-orbit-accent hover:text-white transition-colors text-sm font-bold flex items-center justify-between"
            >
              {t.invitePeople}
              <Icons.UserPlus />
            </button>
            <div className="h-[1px] bg-orbit-700 mx-1" />
            <button 
              onClick={(e) => { e.stopPropagation(); setShowDropdown(false); onEditServer(); }}
              className="w-full text-left px-3 py-2 rounded text-gray-300 hover:bg-orbit-700 hover:text-white transition-colors text-sm font-medium flex items-center justify-between"
            >
              {t.serverSettings}
              <Icons.Settings />
            </button>
            <button 
              onClick={(e) => { e.stopPropagation(); setShowDropdown(false); onAddChannel(ChannelType.TEXT); }}
              className="w-full text-left px-3 py-2 rounded text-gray-300 hover:bg-orbit-700 hover:text-white transition-colors text-sm font-medium flex items-center justify-between"
            >
              {t.createChannel}
              <Icons.Plus />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div>
          <div className="text-xs font-bold text-orbit-500 uppercase px-2 mb-1 flex items-center justify-between group">
            <span>{t.textChannels}</span>
            <button 
              onClick={(e) => { e.stopPropagation(); onAddChannel(ChannelType.TEXT); }}
              className="opacity-0 group-hover:opacity-100 cursor-pointer hover:text-white transition-opacity"
            >
              <Icons.Plus />
            </button>
          </div>
          <div className="space-y-[2px]">
            {textChannels.map(channel => (
              <div
                key={channel.id}
                onClick={() => onSelectChannel(channel)}
                className={`flex items-center px-2 py-1.5 rounded cursor-pointer group transition-colors ${activeChannelId === channel.id ? 'bg-orbit-600 text-white shadow-inner' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}
              >
                <span className="text-orbit-500 mr-1.5 shrink-0"><Icons.Hash /></span>
                <span className="font-medium truncate flex-1">{channel.name}</span>
                <button 
                  onClick={(e) => { e.stopPropagation(); onEditChannel(channel); }}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-black/20 rounded transition-all ml-1 shrink-0"
                >
                  <Icons.Settings />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs font-bold text-orbit-500 uppercase px-2 mb-1 flex items-center justify-between group">
            <span>{t.voiceChannels}</span>
            <button 
              onClick={(e) => { e.stopPropagation(); onAddChannel(ChannelType.VOICE); }}
              className="opacity-0 group-hover:opacity-100 cursor-pointer hover:text-white transition-opacity"
            >
              <Icons.Plus />
            </button>
          </div>
          <div className="space-y-[2px]">
            {voiceChannels.map(channel => {
              const count = (backend as any).getVoiceCount?.(channel.id) ?? backend.getVoiceParticipants(channel.id).length;
              return (
              <div key={channel.id}>
                <div
                  onClick={() => onSelectChannel(channel)}
                  className={`flex items-center px-2 py-1.5 rounded cursor-pointer group transition-colors ${activeChannelId === channel.id ? 'bg-orbit-600/50 text-white' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}
                >
                  <span className="text-orbit-500 mr-1.5 shrink-0"><Icons.Volume2 /></span>
                  <span className="font-medium truncate flex-1">{channel.name}</span>
                  {count > 0 && (
                    <span className="ml-2 text-[10px] font-black text-green-400 bg-green-500/10 px-1.5 py-0.5 rounded border border-green-500/20">
                      {count}
                    </span>
                  )}
                  <VoiceChannelTimer channelId={channel.id} />
                  <button 
                    onClick={(e) => { e.stopPropagation(); onEditChannel(channel); }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-black/20 rounded transition-all ml-1 shrink-0"
                  >
                    <Icons.Settings />
                  </button>
                </div>
                <VoiceChannelParticipants channelId={channel.id} lang={lang} />
              </div>
            )})}
          </div>
        </div>
      </div>
    </div>
  );
};
