
import React, { useEffect, useState } from 'react';
import { User, UserStatus } from '../types';
import { translations } from '../translations';
import { backend } from '../services/backend';

interface MemberSidebarProps {
  lang: 'en' | 'ru';
  members: User[];
  onOpenProfile: (user: User) => void;
  className?: string;
}

// Fixed: Moved MemberItem out and defined as React.FC to handle key prop correctly in TS and improve performance
const MemberItem: React.FC<{ member: User; lang: 'en' | 'ru'; onOpenProfile: (user: User) => void; speaking: boolean }> = ({ member, lang, onOpenProfile, speaking }) => {
  const frame = member.activeFrameId ? backend.getShopItemById(member.activeFrameId) : null;
  const banner = member.activeBannerId ? backend.getShopItemById(member.activeBannerId) : null;
  
  const bannerStyle = banner ? {
    backgroundImage: `url(${banner.value})`,
    backgroundSize: banner.zoom ? `${banner.zoom}%` : 'cover',
    backgroundPosition: `${banner.positionX ?? 50}% ${banner.positionY ?? 50}%`,
    backgroundRepeat: 'no-repeat'
  } : {};

  return (
    <div 
      onClick={() => onOpenProfile(member)}
      className={`flex items-center px-2 py-2 rounded-lg hover:bg-orbit-700/50 cursor-pointer group transition-all relative overflow-hidden h-12 mb-1 ${banner?.animationClass || ''}`}
      style={bannerStyle}
    >
      {banner && (
        <div className="absolute inset-0 bg-gradient-to-r from-orbit-800 via-orbit-800/80 to-transparent pointer-events-none" />
      )}
      
      <div className="relative mr-3 shrink-0 z-10">
        <div className={`w-8 h-8 rounded-full border border-white/5 overflow-hidden bg-orbit-900 ${frame?.animationClass || ''}`} style={{ boxShadow: frame?.value }}>
          <img src={member.avatarUrl} alt={member.username} className="w-full h-full object-cover rounded-full" />
        </div>
        <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-orbit-800 ${member.status === UserStatus.ONLINE ? 'bg-green-500' : 'bg-gray-500'}`} />
        {speaking && (
          <div className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-orbit-800 bg-orbit-accent animate-pulse" />
        )}
      </div>
      
      <div className="flex-1 min-w-0 z-10">
        <div className="text-sm font-bold text-gray-300 group-hover:text-white truncate transition-colors drop-shadow-md flex items-center">
          {member.settings?.nickname || member.username}
        </div>
        <div className="flex items-center space-x-2">
          <span className="text-[9px] text-gray-500 font-bold">LVL {member.level || 1}</span>
          {member.status === UserStatus.ONLINE && (
            <div className="text-[9px] text-green-500/80 font-black uppercase tracking-tighter animate-pulse">
              {lang === 'ru' ? 'В СЕТИ' : 'ONLINE'}
            </div>
          )}
          {banner?.isAnimated && (
             <div className="text-[7px] bg-orbit-accent/40 text-white px-1 rounded font-black tracking-tighter">
                ANIMATED
             </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const MemberSidebar: React.FC<MemberSidebarProps> = ({ lang, members, onOpenProfile, className }) => {
  const t = translations[lang];
  const [speakingTick, setSpeakingTick] = useState(0);

  const onlineMembers = members.filter(m => m.status !== UserStatus.OFFLINE);
  const offlineMembers = members.filter(m => m.status === UserStatus.OFFLINE);

  useEffect(() => {
    const unsub = backend.subscribe?.('voiceSpeakingUpdated', () => {
      setSpeakingTick((v) => v + 1);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  const rootClassName = className ?? 'w-60 bg-orbit-800 border-l border-orbit-700 hidden lg:flex flex-col h-full overflow-hidden';

  return (
    <div className={rootClassName}>
      <div className="h-12 border-b border-orbit-700 flex items-center px-4 shrink-0">
        <h3 className="text-xs font-black text-gray-500 uppercase tracking-widest">{t.members}</h3>
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-6">
        {onlineMembers.length > 0 && (
          <div>
            <h4 className="text-[10px] font-black text-gray-500 uppercase px-2 mb-2 tracking-widest">
              {t.online} — {onlineMembers.length}
            </h4>
            <div className="space-y-0.5">
              {onlineMembers.map(m => (
                <MemberItem
                  key={m.id}
                  member={m}
                  lang={lang}
                  onOpenProfile={onOpenProfile}
                  speaking={Boolean((backend as any).getVoiceSpeaking?.(m.id))}
                />
              ))}
            </div>
          </div>
        )}
        
        {offlineMembers.length > 0 && (
          <div>
            <h4 className="text-[10px] font-black text-gray-500 uppercase px-2 mb-2 tracking-widest">
              {t.offline} — {offlineMembers.length}
            </h4>
            <div className="space-y-0.5 opacity-60">
              {offlineMembers.map(m => (
                <MemberItem
                  key={m.id}
                  member={m}
                  lang={lang}
                  onOpenProfile={onOpenProfile}
                  speaking={Boolean((backend as any).getVoiceSpeaking?.(m.id))}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
