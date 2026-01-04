
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Icons } from './Icons';
import { ChannelType, User, Server, UserStatus, ShopItem, Badge, Achievement, ShopCollection, Channel, NewsPost } from '../types';
import { translations } from '../translations';
import { formatLastSeen } from '../utils/dateUtils';
import { sounds } from '../services/soundService';
import { backend, ACHIEVEMENTS } from '../services/backend';

interface ModalProps {
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  transparent?: boolean;
}

const Modal: React.FC<ModalProps> = ({ onClose, title, children, transparent }) => (
  <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
    <div className={`${transparent ? '' : 'glass-panel'} w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-white/10 animate-in zoom-in-95 duration-200`}>
      {title && (
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white tracking-tight">{title}</h2>
          <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white transition-colors">
            <Icons.X />
          </button>
        </div>
      )}
      <div className={transparent ? '' : 'p-6'}>
        {children}
      </div>
    </div>
  </div>
);

export const ImageLightbox: React.FC<{ url: string; onClose: () => void }> = ({ url, onClose }) => {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-in fade-in" onClick={onClose}>
      <button className="absolute top-6 right-6 text-white/50 hover:text-white transition-colors" onClick={onClose}>
        <Icons.X />
      </button>
      <img src={url} className="max-w-full max-h-full rounded-xl shadow-2xl animate-in zoom-in-95" onClick={e => e.stopPropagation()} alt="Lightbox" />
    </div>
  );
};

export const processFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

export const CreateServerModal: React.FC<{ lang: 'en' | 'ru'; onClose: () => void; onCreate: (name: string, iconUrl?: string) => void }> = ({ lang, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [iconUrl, setIconUrl] = useState('');
  const t = translations[lang];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) onCreate(name, iconUrl);
  };

  return (
    <Modal title={lang === 'ru' ? 'Создать сервер' : 'Create Server'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex justify-center">
            <div 
              onClick={() => fileInputRef.current?.click()}
              className="w-24 h-24 rounded-full bg-orbit-800 border-2 border-dashed border-orbit-700 flex items-center justify-center cursor-pointer hover:border-orbit-accent overflow-hidden"
            >
                {iconUrl ? <img src={iconUrl} className="w-full h-full object-cover" /> : <Icons.Plus />}
                <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if(f) setIconUrl(await processFile(f)); }} />
            </div>
        </div>
        <div>
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t.serverName}</label>
          <input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white outline-none focus:border-orbit-accent" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <button type="submit" disabled={!name.trim()} className="w-full bg-orbit-accent text-white font-bold py-2 rounded-lg hover:bg-orbit-accentHover disabled:opacity-50">
          {lang === 'ru' ? 'Создать' : 'Create'}
        </button>
      </form>
    </Modal>
  );
};

export const CreateChannelModal: React.FC<{ lang: 'en' | 'ru'; type: ChannelType; onClose: () => void; onCreate: (name: string) => void }> = ({ lang, type, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const t = translations[lang];

  return (
    <Modal title={t.createChannel} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onCreate(name); }} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t.channelName}</label>
          <input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white outline-none focus:border-orbit-accent" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === ChannelType.TEXT ? "general" : "Voice Lounge"} autoFocus />
        </div>
        <button type="submit" disabled={!name.trim()} className="w-full bg-orbit-accent text-white font-bold py-2 rounded-lg hover:bg-orbit-accentHover disabled:opacity-50">
          {lang === 'ru' ? 'Создать канал' : 'Create Channel'}
        </button>
      </form>
    </Modal>
  );
};

export const EditChannelModal: React.FC<{ lang: 'en' | 'ru'; channel: Channel; onClose: () => void; onSave: (id: string, name: string) => void; onDelete: (id: string) => void }> = ({ lang, channel, onClose, onSave, onDelete }) => {
  const [name, setName] = useState(channel.name);
  const t = translations[lang];

  return (
    <Modal title={lang === 'ru' ? 'Редактировать канал' : 'Edit Channel'} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t.channelName}</label>
          <input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white outline-none focus:border-orbit-accent" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="flex space-x-2 pt-2">
          <button onClick={() => onSave(channel.id, name)} disabled={!name.trim()} className="flex-1 bg-orbit-accent text-white font-bold py-2 rounded-lg hover:bg-orbit-accentHover transition-colors disabled:opacity-50">
            {t.saveChanges}
          </button>
          <button onClick={() => { if(confirm(t.confirmDelete)) onDelete(channel.id); }} className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg transition-all font-bold">
            <Icons.X />
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const EditServerModal: React.FC<{ lang: 'en' | 'ru'; server: Server; currentUser: User; onClose: () => void; onSave: (id: string, data: any) => void; onDelete: (id: string) => void; onLeave: (id: string) => void }> = ({ lang, server, currentUser, onClose, onSave, onDelete, onLeave }) => {
  const [name, setName] = useState(server.name);
  const [iconUrl, setIconUrl] = useState(server.iconUrl || '');
  const t = translations[lang];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOwner = server.ownerId === currentUser.id;

  return (
    <Modal title={t.serverSettings} onClose={onClose}>
      <div className="space-y-6">
        <div className="flex justify-center">
            <div 
              onClick={() => isOwner && fileInputRef.current?.click()}
              className={`w-24 h-24 rounded-full bg-orbit-800 border-2 border-dashed border-orbit-700 flex items-center justify-center overflow-hidden ${isOwner ? 'cursor-pointer hover:border-orbit-accent' : ''}`}
            >
                {iconUrl ? <img src={iconUrl} className="w-full h-full object-cover" /> : <span className="text-2xl font-bold">{server.name.substring(0, 2)}</span>}
                {isOwner && <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if(f) setIconUrl(await processFile(f)); }} />}
            </div>
        </div>
        
        <div>
           <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{t.serverName}</label>
           <input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white outline-none focus:border-orbit-accent" value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} />
        </div>

        {isOwner && (
            <div className="flex space-x-2">
                <button onClick={() => onSave(server.id, { name, iconUrl })} className="flex-1 bg-orbit-accent text-white font-bold py-2 rounded-lg hover:bg-orbit-accentHover">
                    {t.saveChanges}
                </button>
                <button onClick={() => onDelete(server.id)} className="px-4 bg-red-500/10 text-red-500 font-bold rounded-lg hover:bg-red-500 hover:text-white transition-colors">
                    <Icons.X />
                </button>
            </div>
        )}
        {!isOwner && (
          <div className="space-y-3">
            <div className="text-center text-xs text-gray-500 italic">
              {lang === 'ru' ? 'Вы не владелец этого сервера.' : 'You do not own this server.'}
            </div>
            <button
              onClick={() => {
                const message = lang === 'ru' ? `Выйти из сервера "${server.name}"?` : `Leave server "${server.name}"?`;
                if (confirm(message)) onLeave(server.id);
              }}
              className="w-full bg-red-500/10 text-red-500 font-bold py-2 rounded-lg hover:bg-red-500 hover:text-white transition-colors"
            >
              {lang === 'ru' ? 'Выйти из сервера' : 'Leave server'}
            </button>
          </div>
        )}
        {isOwner && (
          <div className="text-center text-xs text-gray-500 italic">
            {lang === 'ru'
              ? 'Владелец не может выйти (только удалить).'
              : 'Owner cannot leave (delete only).'}
          </div>
        )}
      </div>
    </Modal>
  );
};

export const InviteModal: React.FC<{ 
  lang: 'en' | 'ru'; 
  server: Server; 
  currentUser: User; 
  onClose: () => void; 
  onInvite: (serverId: string, targetId: string) => void;
  onInviteByUsername: (serverId: string, username: string) => Promise<void>;
}> = ({ lang, server, currentUser, onClose, onInvite, onInviteByUsername }) => {
  const t = translations[lang];
  const [manualUsername, setManualUsername] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  const friends = currentUser.friends?.filter(f => f.status === 'ACCEPTED') || [];

  const handleManualInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUsername.trim() || isInviting) return;
    setIsInviting(true);
    try {
      await onInviteByUsername(server.id, manualUsername.trim());
      setManualUsername('');
      sounds.playJoin();
    } catch (err) {
      alert(lang === 'ru' ? 'Пользователь не найден!' : 'User not found!');
    } finally {
      setIsInviting(false);
    }
  };

  return (
    <Modal title={t.invitePeople} onClose={onClose}>
      <div className="space-y-6">
        {/* Manual Invite Section */}
        <form onSubmit={handleManualInvite} className="space-y-2">
          <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest block px-1">{t.inviteByTag}</label>
          <div className="flex gap-2">
            <input 
              type="text" 
              className="flex-1 bg-orbit-900 border border-orbit-700 rounded-xl px-4 py-2 text-sm text-white outline-none focus:border-orbit-accent transition-all"
              placeholder={t.inviteByTagPlaceholder}
              value={manualUsername}
              onChange={(e) => setManualUsername(e.target.value)}
            />
            <button 
              type="submit"
              disabled={!manualUsername.trim() || isInviting}
              className="px-4 py-2 bg-orbit-accent hover:bg-orbit-accentHover text-white text-xs font-black uppercase rounded-xl transition-all disabled:opacity-50 shadow-lg shadow-orbit-accent/20"
            >
              {isInviting ? '...' : t.inviteButton}
            </button>
          </div>
        </form>

        <div className="h-[1px] bg-white/5 mx-1" />

        {/* Friends List Section */}
        <div className="space-y-4">
          <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest block px-1">{t.inviteFromOrbit}</label>
          {friends.length > 0 ? (
            <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-2">
              {friends.map(f => {
                const isMember = server.memberIds.includes(f.user.id);
                return (
                  <div key={f.id} className="flex items-center justify-between p-2 rounded-lg bg-orbit-900 border border-white/5">
                    <div className="flex items-center space-x-3">
                      <img src={f.user.avatarUrl} className="w-8 h-8 rounded-full" />
                      <span className="font-bold text-sm text-white">{f.user.username}</span>
                    </div>
                    <button 
                      disabled={isMember}
                      onClick={() => { onInvite(server.id, f.user.id); }}
                      className={`px-3 py-1 rounded-lg text-xs font-black uppercase transition-all ${isMember ? 'bg-gray-700 text-gray-400' : 'bg-green-600 text-white hover:bg-green-700 shadow-lg shadow-green-600/20'}`}
                    >
                      {isMember ? (lang === 'ru' ? 'В группе' : 'Joined') : t.inviteButton}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-gray-500 text-xs font-bold text-center py-4 bg-orbit-900/50 rounded-xl border border-dashed border-white/5">
              {t.noFriends}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
};

export const UserProfileModal: React.FC<{ lang: 'en' | 'ru'; user: User; onClose: () => void }> = ({ lang, user, onClose }) => {
    const t = translations[lang];
    const frame = user.activeFrameId ? backend.getShopItemById(user.activeFrameId) : null;
    const banner = user.activeBannerId ? backend.getShopItemById(user.activeBannerId) : null;

    const bannerStyle = banner ? {
        backgroundImage: `url(${banner.value})`,
        backgroundSize: banner.zoom ? `${banner.zoom}%` : 'cover',
        backgroundPosition: `${banner.positionX ?? 50}% ${banner.positionY ?? 50}%`,
        backgroundRepeat: 'no-repeat'
    } : {};

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in" onClick={onClose}>
            <div className="w-full max-w-md bg-orbit-800 rounded-2xl overflow-hidden shadow-2xl border border-white/10 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                <div className={`h-32 bg-orbit-700 relative ${banner?.animationClass || ''}`} style={bannerStyle}>
                    {banner && <div className="absolute inset-0 bg-gradient-to-t from-orbit-800 to-transparent" />}
                </div>
                
                <div className="px-6 pb-6 relative flex flex-col">
                    <div className="relative pt-12 flex flex-col">
                        <div className="absolute -top-12 left-0">
                            <div className={`w-24 h-24 rounded-full border-4 border-orbit-800 bg-orbit-800 relative z-20 ${frame?.animationClass || ''}`} style={{ boxShadow: frame?.value }}>
                                <img src={user.avatarUrl} className="w-full h-full rounded-full object-cover" />
                                <div className={`absolute bottom-1 right-1 w-5 h-5 rounded-full border-4 border-orbit-800 z-30 ${user.status === UserStatus.ONLINE ? 'bg-green-500' : 'bg-gray-500'}`} />
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                            <h2 className="text-2xl font-black text-white tracking-tight truncate leading-tight">
                                {user.settings?.nickname || user.username}
                            </h2>
                            <span className="text-sm font-bold text-gray-500 shrink-0 self-center opacity-60">#{user.discriminator}</span>
                        </div>
                    </div>
                    
                    <div className="mt-4 flex flex-wrap gap-2">
                         {user.badges?.map(b => (
                             <div key={b.id} className="w-8 h-8 rounded bg-orbit-900 border border-white/5 flex items-center justify-center text-lg shadow-inner" title={b.label} style={{ color: b.color }}>
                                 {b.icon}
                             </div>
                         ))}
                         {user.activeBadgeIds?.map(id => {
                             const badge = user.badges?.find(b => b.id === id);
                             if (badge) {
                                 return (
                                    <div key={id} className="w-8 h-8 rounded bg-orbit-900 border border-white/5 flex items-center justify-center text-lg shadow-inner" title={badge.label} style={{ color: badge.color }}>
                                        {badge.icon}
                                    </div>
                                 );
                             }
                             return null;
                         })}
                    </div>
                    
                    <div className="mt-6 p-4 bg-orbit-900/50 rounded-xl border border-white/5 space-y-3 shadow-inner">
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">{t.level}</span>
                            <span className="text-white font-black text-sm">LVL {user.level}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">{t.statsMessagesSent}</span>
                            <span className="text-white font-bold text-sm">{user.stats.messagesSent}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">{t.lastSeen}</span>
                            <span className="text-white font-bold text-xs">{user.status === UserStatus.ONLINE ? (lang === 'ru' ? 'В сети' : 'Online') : formatLastSeen(user.lastActiveAt, lang)}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const CreateBannerModal: React.FC<{ lang: 'en' | 'ru'; collections: ShopCollection[]; onClose: () => void; onCreate: (item: Omit<ShopItem, 'id'>) => void }> = ({ lang, collections, onClose, onCreate }) => {
  const t = translations[lang];
  const [name, setName] = useState('');
  const [price, setPrice] = useState(5000);
  const [url, setUrl] = useState('');
  const [rarity, setRarity] = useState<ShopItem['rarity']>('RARE');
  const [showAnimatedLabel, setShowAnimatedLabel] = useState(false);
  const [enableMovement, setEnableMovement] = useState(false);
  const [posMode, setPosMode] = useState<'url' | 'file'>('file');
  const [categoryId, setCategoryId] = useState<string>('');
  
  const [zoom, setZoom] = useState(100);
  const [positionX, setPositionX] = useState(50);
  const [positionY, setPositionY] = useState(50);

  const fileRef = useRef<HTMLInputElement>(null);
  const categories = collections.filter(c => !c.archived).map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    isArchived: c.archived
  }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    onCreate({ name, price, type: 'BANNER', value: url, rarity, isAnimated: showAnimatedLabel, animationClass: enableMovement ? 'anim-banner-slide' : undefined, zoom, positionX, positionY, categoryId: categoryId || undefined });
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) { const base64 = await processFile(f); setUrl(base64); }
  };

  return (
    <Modal title={lang === 'ru' ? 'Редактор баннеров' : 'Banner Creator'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">{lang === 'ru' ? 'Предпросмотр' : 'Preview'}</label>
          <div className="h-32 bg-orbit-900 rounded-xl overflow-hidden border border-white/10 relative">
            {url ? (
              <div className={`w-full h-full ${enableMovement ? 'anim-banner-slide' : ''}`} style={{ backgroundImage: `url(${url})`, backgroundSize: `${zoom}%`, backgroundPosition: `${positionX}% ${positionY}%`, backgroundRepeat: 'no-repeat' }} />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-gray-600 bg-orbit-800 border-2 border-dashed border-orbit-700">
                <Icons.Briefcase /><span className="text-xs font-bold mt-2">{lang === 'ru' ? 'Загрузите изображение' : 'No image loaded'}</span>
              </div>
            )}
            <div className="absolute top-2 left-2 flex flex-col items-start gap-1">{showAnimatedLabel && <div className="px-2 py-0.5 bg-orbit-accent/80 text-[7px] font-black text-white rounded uppercase backdrop-blur animate-pulse">Animated</div>}</div>
            <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/50 text-[8px] font-black text-white rounded backdrop-blur">{rarity}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className="block text-[10px] font-black text-gray-500 uppercase mb-1 tracking-widest">{lang === 'ru' ? 'Имя' : 'Name'}</label><input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white font-bold text-sm outline-none focus:border-orbit-accent" value={name} onChange={(e) => setName(e.target.value)} placeholder="Neon Dreams" /></div>
          <div><label className="block text-[10px] font-black text-gray-500 uppercase mb-1 tracking-widest">{lang === 'ru' ? 'Цена (OC)' : 'Price (OC)'}</label><input type="number" className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white font-bold text-sm outline-none" value={price} onChange={(e) => setPrice(parseInt(e.target.value) || 0)} /></div>
        </div>
        <div><label className="block text-[10px] font-black text-gray-500 uppercase mb-1 tracking-widest">{lang === 'ru' ? 'Коллекция' : 'Collection'}</label><select className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white text-xs outline-none" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">{lang === 'ru' ? 'Без коллекции' : 'No Collection'}</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="flex bg-orbit-900 rounded-lg p-1"><button type="button" onClick={() => setPosMode('file')} className={`flex-1 py-1 rounded text-[10px] font-black uppercase transition-all ${posMode === 'file' ? 'bg-orbit-700 text-white' : 'text-gray-500'}`}>{lang === 'ru' ? 'Файл' : 'File'}</button><button type="button" onClick={() => setPosMode('url')} className={`flex-1 py-1 rounded text-[10px] font-black uppercase transition-all ${posMode === 'url' ? 'bg-orbit-700 text-white' : 'text-gray-500'}`}>URL</button></div>
        {posMode === 'file' ? (
          <div onClick={() => fileRef.current?.click()} className="w-full h-16 border-2 border-dashed border-orbit-700 rounded-lg flex items-center justify-center cursor-pointer hover:border-orbit-accent hover:bg-orbit-accent/5 transition-all text-gray-500 group"><Icons.Plus /><span className="text-xs font-bold ml-2 group-hover:text-white transition-colors">{lang === 'ru' ? 'Загрузить с ПК' : 'Upload from PC'}</span><input ref={fileRef} type="file" className="hidden" accept="image/*" onChange={handleFileChange} /></div>
        ) : (
          <input className="w-full bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white font-medium text-xs outline-none" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
        )}
        <div className="bg-orbit-800/50 p-3 rounded-lg border border-white/5 space-y-3"><div className="grid grid-cols-2 gap-4"><div><div className="flex justify-between text-[8px] font-black text-gray-500 uppercase mb-1"><span>{lang === 'ru' ? 'Зум' : 'Zoom'}</span><span className="text-orbit-accent">{zoom}%</span></div><input type="range" min="100" max="300" step="1" value={zoom} onChange={(e) => setZoom(parseInt(e.target.value))} className="w-full h-1 bg-orbit-900 rounded-lg appearance-none cursor-pointer accent-orbit-accent" /></div><div><div className="flex justify-between text-[8px] font-black text-gray-500 uppercase mb-1"><span>{lang === 'ru' ? 'Вертикаль' : 'Vertical'}</span><span className="text-orbit-accent">{positionY}%</span></div><input type="range" min="0" max="100" step="1" value={positionY} onChange={(e) => setPositionY(parseInt(e.target.value))} className="w-full h-1 bg-orbit-900 rounded-lg appearance-none cursor-pointer accent-orbit-accent" /></div><div className="col-span-2"><div className="flex justify-between text-[8px] font-black text-gray-500 uppercase mb-1"><span>{lang === 'ru' ? 'Горизонталь' : 'Horizontal'}</span><span className="text-orbit-accent">{positionX}%</span></div><input type="range" min="0" max="100" step="1" value={positionX} onChange={(e) => setPositionX(parseInt(e.target.value))} className="w-full h-1 bg-orbit-900 rounded-lg appearance-none cursor-pointer accent-orbit-accent" /></div></div></div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center space-x-2 cursor-pointer p-2 bg-orbit-900/50 rounded-lg border border-white/5 group"><input type="checkbox" className="hidden" checked={showAnimatedLabel} onChange={e => setShowAnimatedLabel(e.target.checked)} /><div className={`w-8 h-4 rounded-full transition-colors relative ${showAnimatedLabel ? 'bg-orbit-accent' : 'bg-orbit-700'}`}><div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${showAnimatedLabel ? 'left-4.5' : 'left-0.5'}`} /></div><span className="text-[9px] font-black uppercase text-gray-500 group-hover:text-gray-300 leading-none">{lang === 'ru' ? 'Тэг "Animated"' : 'Animated Tag'}</span></label>
          <label className="flex items-center space-x-2 cursor-pointer p-2 bg-orbit-900/50 rounded-lg border border-white/5 group"><input type="checkbox" className="hidden" checked={enableMovement} onChange={e => setEnableMovement(e.target.checked)} /><div className={`w-8 h-4 rounded-full transition-colors relative ${enableMovement ? 'bg-orbit-accent' : 'bg-orbit-700'}`}><div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${enableMovement ? 'left-4.5' : 'left-0.5'}`} /></div><span className="text-[9px] font-black uppercase text-gray-500 group-hover:text-gray-300 leading-none">{lang === 'ru' ? 'Движение' : 'Movement'}</span></label>
        </div>
        <div className="flex items-center space-x-3"><select className="flex-1 bg-orbit-900 border border-orbit-700 rounded-lg p-2 text-white text-xs outline-none" value={rarity} onChange={(e) => setRarity(e.target.value as any)}><option value="COMMON">COMMON</option><option value="RARE">RARE</option><option value="EPIC">EPIC</option><option value="LEGENDARY">LEGENDARY</option></select><button type="submit" disabled={!name.trim() || !url.trim()} className="flex-[2] bg-orbit-accent text-white font-black py-2.5 rounded-xl transition-all disabled:opacity-50 hover:bg-orbit-accentHover shadow-lg shadow-orbit-accent/20 uppercase tracking-widest text-[9px]">{lang === 'ru' ? 'Создать баннер' : 'Create Banner'}</button></div>
      </form>
    </Modal>
  );
};

export const CategoryManagerModal: React.FC<{ lang: 'en' | 'ru'; onClose: () => void; onRefresh: () => void | Promise<void> }> = ({ lang, onClose, onRefresh }) => {
    const [categories, setCategories] = useState<ShopCollection[]>([]);
    const [name, setName] = useState('');
    const [color, setColor] = useState('#FFFFFF');
    const [editingId, setEditingId] = useState<string | null>(null);

    const loadCollections = async () => {
        try {
            const state = await backend.getShopState();
            setCategories(Array.isArray(state.collections) ? state.collections.slice().sort((a, b) => a.order - b.order) : []);
        } catch (err) {
            console.error('[CategoryManagerModal] load collections failed:', err);
            alert(lang === 'ru' ? 'Ошибка загрузки коллекций.' : 'Failed to load collections.');
        }
    };

    useEffect(() => {
        void loadCollections();
        const unsub = backend.subscribe('shopUpdated', () => { void loadCollections(); });
        return () => { unsub(); };
    }, []);

    const handleAddOrUpdate = async () => {
        if (!name.trim()) return;
        try {
            if (editingId) await backend.updateShopCollection(editingId, { name: name.trim(), color });
            else await backend.createShopCollection({ name: name.trim(), color, order: categories.length });
            await loadCollections();
            await onRefresh();
            resetForm();
            sounds.playClick();
        } catch (err) {
            console.error('[CategoryManagerModal] save collection failed:', err);
            alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка сохранения коллекции.' : 'Failed to save collection.'));
        }
    };
    const resetForm = () => { setName(''); setColor('#FFFFFF'); setEditingId(null); };
    const handleEdit = (cat: ShopCollection) => { setEditingId(cat.id); setName(cat.name); setColor(cat.color || '#FFFFFF'); sounds.playClick(); };
    const handleToggleArchive = async (cat: ShopCollection) => {
        try {
            await backend.updateShopCollection(cat.id, { archived: !cat.archived });
            await loadCollections();
            await onRefresh();
            sounds.playClick();
        } catch (err) {
            console.error('[CategoryManagerModal] archive collection failed:', err);
            alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка архивации.' : 'Failed to archive collection.'));
        }
    };
    const handleRemove = async (id: string) => {
        if (!confirm(lang === 'ru' ? 'Удалить коллекцию навсегда? Все предметы из нее переместятся в общую.' : 'Delete collection permanently? All items will move back to general.')) return;
        try {
            await backend.removeShopCollection(id);
            await loadCollections();
            await onRefresh();
            sounds.playLeave();
        } catch (err) {
            console.error('[CategoryManagerModal] remove collection failed:', err);
            alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка удаления коллекции.' : 'Failed to delete collection.'));
        }
    };
    const handleMove = async (id: string, direction: 'up' | 'down') => {
        const idx = categories.findIndex((c) => c.id === id);
        if (idx === -1) return;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= categories.length) return;
        try {
            const current = categories[idx];
            const target = categories[targetIdx];
            await backend.updateShopCollection(current.id, { order: target.order });
            await loadCollections();
            await onRefresh();
            sounds.playClick();
        } catch (err) {
            console.error('[CategoryManagerModal] move collection failed:', err);
            alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка сортировки коллекций.' : 'Failed to reorder collection.'));
        }
    };
    return (
        <Modal title={lang === 'ru' ? 'Управление коллекциями' : 'Manage Collections'} onClose={onClose}>
            <div className="space-y-6">
                <div className="space-y-3 p-3 bg-orbit-900 rounded-xl border border-white/5 shadow-inner"><div className="flex space-x-2"><input className="flex-1 bg-orbit-800 border border-orbit-700 rounded-xl p-3 text-white text-sm outline-none focus:border-orbit-accent transition-all" placeholder={lang === 'ru' ? 'Название коллекции...' : 'Collection name...'} value={name} onChange={e => setName(e.target.value)} autoFocus /><input type="color" className="w-12 h-12 bg-transparent border-none cursor-pointer p-0 shrink-0" value={color} onChange={e => setColor(e.target.value)} title={lang === 'ru' ? 'Цвет коллекции' : 'Collection color'} /></div><div className="flex space-x-2">{editingId && <button onClick={resetForm} className="flex-1 bg-orbit-700 text-gray-300 py-3 rounded-xl font-black uppercase text-[10px] tracking-widest hover:bg-orbit-600 transition-colors">{lang === 'ru' ? 'ОТМЕНА' : 'CANCEL'}</button>}<button onClick={handleAddOrUpdate} className="flex-[2] bg-orbit-accent text-white py-3 rounded-xl font-black uppercase text-[10px] tracking-widest hover:bg-orbit-accentHover transition-colors shadow-lg shadow-orbit-accent/20">{editingId ? (lang === 'ru' ? 'СОХРАНИТЬ' : 'SAVE CHANGES') : (lang === 'ru' ? 'ДОБАВИТЬ КОЛЛЕКЦИЮ' : 'ADD COLLECTION')}</button></div></div>
                <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">{categories.length > 0 ? categories.map((cat, index) => (<div key={cat.id} className={`flex items-center justify-between p-3 bg-orbit-900/50 rounded-xl border border-white/5 group transition-all ${cat.archived ? 'opacity-50' : ''}`}><div className="flex items-center"><div className="flex flex-col space-y-0.5 mr-3"><button onClick={() => handleMove(cat.id, 'up')} disabled={index === 0} className="text-gray-500 hover:text-white disabled:opacity-20 disabled:cursor-not-allowed"><Icons.ChevronUp /></button><button onClick={() => handleMove(cat.id, 'down')} disabled={index === categories.length - 1} className="text-gray-500 hover:text-white disabled:opacity-20 disabled:cursor-not-allowed"><Icons.ChevronDown /></button></div><div className="flex items-center space-x-3 overflow-hidden"><div className="w-4 h-4 rounded-full border border-white/10 shrink-0" style={{ backgroundColor: cat.color }} /><span className="text-white font-bold text-sm truncate" style={{ color: cat.color }}>{cat.name}{cat.archived && <span className="ml-2 text-[8px] bg-orbit-700 px-1 rounded uppercase">{lang === 'ru' ? 'Архив' : 'Archived'}</span>}</span></div></div><div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-all"><button onClick={() => handleEdit(cat)} className="text-gray-400 p-1.5 hover:bg-white/5 rounded-lg transition-all" title={lang === 'ru' ? 'Редактировать' : 'Edit'}><Icons.Settings /></button><button onClick={() => handleToggleArchive(cat)} className={`${cat.archived ? 'text-orbit-accent' : 'text-gray-400'} p-1.5 hover:bg-white/5 rounded-lg transition-all`} title={cat.archived ? (lang === 'ru' ? 'Разархивировать' : 'Unarchive') : (lang === 'ru' ? 'В архив' : 'Archive')}><Icons.Briefcase /></button><button onClick={() => handleRemove(cat.id)} className="text-red-500 p-1.5 hover:bg-red-500/10 rounded-lg transition-all" title={lang === 'ru' ? 'Удалить' : 'Delete'}><Icons.X /></button></div></div>)) : (<div className="text-center py-6 text-gray-500 text-xs font-bold italic">{lang === 'ru' ? 'Коллекции не созданы' : 'No collections created yet'}</div>)}</div>
            </div>
        </Modal>
    );
};

const BadgeItemCard: React.FC<{ badge: Badge; isActive: boolean; onToggle: (id: string) => void; lang: 'en' | 'ru'; t: any }> = ({ badge, isActive, onToggle, lang, t }) => {
  return (
    <div className={`p-4 rounded-2xl bg-orbit-900/50 border transition-all group flex flex-col items-center justify-center text-center ${isActive ? 'border-orbit-accent bg-orbit-accent/5 shadow-lg' : 'border-white/5 hover:border-white/10'}`}>
      <div className="w-16 h-16 rounded-xl bg-orbit-800 flex items-center justify-center text-3xl mb-3 shadow-inner" style={{ color: badge.color }}>
        {badge.icon}
      </div>
      <div className="font-bold text-white text-sm truncate w-full mb-1">{badge.label}</div>
      <button onClick={() => onToggle(badge.id)} className={`mt-2 w-full py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${isActive ? 'bg-white text-black' : 'bg-orbit-700 text-gray-400 hover:text-white'}`}>
        {isActive ? t.unequip : t.equip}
      </button>
    </div>
  );
};

const InventoryItemCard: React.FC<{ item: ShopItem; user: User; onUpdate: (key: string, value: any) => void; lang: 'en' | 'ru'; t: any }> = ({ item, user, onUpdate, lang, t }) => {
  const isEquipped = item.type === 'FRAME' ? user.activeFrameId === item.id : user.activeBannerId === item.id;
  
  const bannerStyle = item.type === 'BANNER' ? {
    backgroundImage: `url(${item.value})`,
    backgroundSize: item.zoom ? `${item.zoom}%` : 'cover',
    backgroundPosition: `${item.positionX ?? 50}% ${item.positionY ?? 50}%`,
    backgroundRepeat: 'no-repeat'
  } : {};

  const handleEquip = () => {
    const type = item.type === 'FRAME' ? 'activeFrameId' : 'activeBannerId';
    onUpdate(type, isEquipped ? undefined : item.id);
    sounds.playClick();
  };

  return (
    <div className={`p-4 rounded-2xl bg-orbit-900/50 border transition-all group flex flex-col ${isEquipped ? 'border-orbit-accent bg-orbit-accent/5 shadow-lg' : 'border-white/5 hover:border-white/10'}`}>
      <div className="h-20 bg-orbit-800 rounded-xl overflow-hidden mb-3 flex items-center justify-center">
        {item.type === 'BANNER' ? (
          <div className="w-full h-full" style={bannerStyle} />
        ) : (
          <div className="w-12 h-12 rounded-full relative shadow-lg" style={{ boxShadow: item.value }}>
             <img src={user.avatarUrl} className="w-full h-full rounded-full object-cover border-2 border-orbit-900" alt="avatar" />
          </div>
        )}
      </div>
      <div className="font-bold text-white text-xs truncate mb-1">{item.name}</div>
      <div className="text-[8px] font-black text-gray-500 uppercase tracking-widest mb-3">{item.type}</div>
      <button onClick={handleEquip} className={`mt-auto w-full py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${isEquipped ? 'bg-white text-black' : 'bg-orbit-700 text-gray-400 hover:text-white'}`}>
        {isEquipped ? t.unequip : t.equip}
      </button>
    </div>
  );
};

const LevelRewards: React.FC<{ lang: 'en' | 'ru'; userLevel: number }> = ({ lang, userLevel }) => {
  const milestones: Record<number, { reward: string; icon: string; color?: string }> = {
    5: { reward: "500 OC", icon: "💰" },
    10: { reward: "Rookie Badge", icon: "🌟", color: "#10B981" },
    15: { reward: "1500 OC", icon: "💰" },
    25: { reward: "Pilot Badge", icon: "🚀", color: "#6366F1" },
    35: { reward: "3000 OC", icon: "💰" },
    50: { reward: "Veteran Badge", icon: "🎖️", color: "#FBBF24" },
    75: { reward: "10000 OC", icon: "💰" },
    100: { reward: "Legend Badge", icon: "👑", color: "#EF4444" },
  };

  const levels = Array.from({ length: 100 }, (_, i) => i + 1);

  return (
    <div className="space-y-2">
      {levels.map(lvl => {
        const isReached = userLevel >= lvl;
        const milestone = milestones[lvl];
        const isGenericReward = !milestone && lvl % 5 === 0;
        const rewardText = milestone ? milestone.reward : (isGenericReward ? `${lvl * 50} OC` : null);
        const rewardIcon = milestone ? milestone.icon : (isGenericReward ? "💰" : null);

        return (
          <div 
            key={lvl} 
            className={`p-3 rounded-xl border flex items-center justify-between transition-all ${
              isReached 
                ? 'bg-orbit-accent/10 border-orbit-accent/30 shadow-inner' 
                : 'bg-orbit-900/50 border-white/5 opacity-60'
            }`}
          >
            <div className="flex items-center space-x-4">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs ${
                isReached ? 'bg-orbit-accent text-white' : 'bg-orbit-800 text-gray-500'
              }`}>
                {lvl}
              </div>
              <div>
                <div className={`text-[10px] font-black uppercase tracking-widest ${isReached ? 'text-orbit-accent' : 'text-gray-500'}`}>
                   Level {lvl}
                </div>
                {rewardText && (
                   <div className="flex items-center space-x-1 mt-0.5">
                      <span className="text-lg leading-none">{rewardIcon}</span>
                      <span className="text-xs font-bold text-white truncate">{rewardText}</span>
                   </div>
                )}
              </div>
            </div>
            {isReached && <span className="text-[8px] font-black text-green-500 uppercase bg-green-500/10 px-1.5 py-0.5 rounded border border-green-500/20">Reached</span>}
          </div>
        );
      })}
    </div>
  );
};

const normalizeThresholdDb = (value?: number) => {
  if (value === undefined || value === null) return -50;
  if (value >= 0) return -80 + (value / 100) * 60;
  return value;
};

const MicTest: React.FC<{ lang: 'en' | 'ru'; threshold?: number; microphoneId?: string; audioOutputId?: string }> = ({ lang, threshold, microphoneId, audioOutputId }) => {
  const [isTesting, setIsTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [statusText, setStatusText] = useState<string | null>(null);
  const t = translations[lang];
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const levelIntervalRef = useRef<number | null>(null);
  const levelDbRef = useRef(-90);

  const cleanup = () => {
    console.info('[MicTest] stop');
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (sourceRef.current) sourceRef.current.disconnect();
    if (analyserRef.current) analyserRef.current.disconnect();
    sourceRef.current = null;
    analyserRef.current = null;
    if (levelIntervalRef.current) {
      clearInterval(levelIntervalRef.current);
      levelIntervalRef.current = null;
    }
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.srcObject = null;
      audioRef.current.remove();
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setLevel(0);
    setStatusText(null);
    setIsTesting(false);
  };

  const resumeAudioContext = async (ctx: AudioContext) => {
    try {
      await ctx.resume();
    } catch (err) {
      setStatusText(lang === 'ru' ? 'Нажми в окно, чтобы включить звук' : 'Click the window to enable audio');
    }
    if (ctx.state === 'suspended') {
      setStatusText(lang === 'ru' ? 'Нажми в окно, чтобы включить звук' : 'Click the window to enable audio');
      const retry = async () => {
        await ctx.resume().catch(() => {});
      };
      window.addEventListener('pointerdown', retry, { once: true });
      window.addEventListener('keydown', retry, { once: true });
    }
  };

  const thresholdDb = useMemo(() => (threshold !== undefined ? normalizeThresholdDb(threshold) : undefined), [threshold]);

  const startTest = async () => {
    try {
      setStatusText(null);
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      };
      if (microphoneId && microphoneId !== 'default') {
        audioConstraints.deviceId = { exact: microphoneId };
      }

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      } catch (err: any) {
        if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') {
          console.warn('[MicTest] fallback to default mic', err?.name);
          setStatusText(lang === 'ru' ? 'микрофон не найден, использую default' : 'microphone not found, using default');
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } else {
          throw err;
        }
      }

      streamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      if (track) {
        console.info('[MicTest] track', track.label, track.enabled, track.muted, track.readyState, track.getSettings());
      }

      if (!audioRef.current) {
        audioRef.current = document.createElement('audio');
        audioRef.current.autoplay = true;
        audioRef.current.playsInline = true;
        audioRef.current.muted = false;
        audioRef.current.volume = 1;
      }
      if (audioContainerRef.current && audioRef.current && !audioContainerRef.current.contains(audioRef.current)) {
        audioContainerRef.current.appendChild(audioRef.current);
      }
      audioRef.current.srcObject = stream;
      try {
        await audioRef.current.play();
      } catch (err: any) {
        console.warn('[MicTest] audio.play failed', err?.name || err);
      }
      if (audioOutputId && audioOutputId !== 'default') {
        const el: any = audioRef.current;
        if (typeof el.setSinkId === 'function') {
          try {
            await el.setSinkId(audioOutputId);
          } catch (err) {
            console.warn('[MicTest] setSinkId failed', err);
          }
        }
      }

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioContextRef.current = ctx;
      await resumeAudioContext(ctx);

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      sourceRef.current = source;
      analyserRef.current = analyser;

      const hasFloat = typeof analyser.getFloatTimeDomainData === 'function';
      const floatBuffer = hasFloat ? new Float32Array(analyser.fftSize) : null;
      const byteBuffer = hasFloat ? null : new Uint8Array(analyser.fftSize);
      let lastLevel = 0;
      let lastDb = -90;
      let lastUpdate = 0;
      const update = () => {
        const now = performance.now();
        if (now - lastUpdate < 40) {
          rafRef.current = requestAnimationFrame(update);
          return;
        }
        lastUpdate = now;
        let rms = 0;
        if (hasFloat && floatBuffer) {
          analyser.getFloatTimeDomainData(floatBuffer);
          let sum = 0;
          for (let i = 0; i < floatBuffer.length; i++) {
            const v = floatBuffer[i];
            sum += v * v;
          }
          rms = Math.sqrt(sum / floatBuffer.length);
        } else if (byteBuffer) {
          analyser.getByteTimeDomainData(byteBuffer);
          let sum = 0;
          for (let i = 0; i < byteBuffer.length; i++) {
            const v = (byteBuffer[i] - 128) / 128;
            sum += v * v;
          }
          rms = Math.sqrt(sum / byteBuffer.length);
        }

        const levelDb = rms > 0 ? 20 * Math.log10(rms) : -90;
        const clampedDb = Math.max(-90, Math.min(0, levelDb));
        const level01 = (clampedDb + 90) / 90;
        const nextLevel = Math.min(100, Math.max(0, Math.round(level01 * 100)));
        if (Math.abs(nextLevel - lastLevel) >= 1) {
          lastLevel = nextLevel;
          setLevel(nextLevel);
        }
        lastDb = clampedDb;
        levelDbRef.current = clampedDb;
        rafRef.current = requestAnimationFrame(update);
      };
      update();

      levelIntervalRef.current = window.setInterval(() => {
        console.info('[MicTest] level', lastLevel);
        if (lastLevel === 0 && analyserRef.current) {
          const sample = hasFloat && floatBuffer ? Array.from(floatBuffer.slice(0, 10)) : byteBuffer ? Array.from(byteBuffer.slice(0, 10)) : [];
          console.info('[MicTest] data', sample, 'ctx', ctx.state, 'db', lastDb);
        }
      }, 1000);

      console.info('[MicTest] started', { microphoneId, audioOutputId, ctxState: ctx.state });
      setIsTesting(true);
    } catch (err: any) {
      console.error('[MicTest] failed', err?.name || err, err?.message || err);
      setStatusText(err?.name || 'Error');
      cleanup();
    }
  };

  const stopTest = () => {
    cleanup();
  };

  useEffect(() => { return () => stopTest(); }, []);

  const isSpeaking = thresholdDb !== undefined ? levelDbRef.current > thresholdDb : levelDbRef.current > -50;
  const thresholdPercent = thresholdDb !== undefined ? Math.min(100, Math.max(0, Math.round(((thresholdDb + 90) / 90) * 100))) : null;

  return (
    <div className="bg-orbit-900/50 p-6 rounded-2xl border border-white/5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-bold text-white uppercase tracking-widest">{t.micTest}</div>
          <div className="text-[10px] text-gray-500 mt-1">{isTesting ? (isSpeaking ? t.micTestDetected : t.micTestListening) : t.micTestPrompt}</div>
        </div>
        <div className="flex items-center space-x-3">
          {statusText && <span className="text-[10px] text-red-400">{statusText}</span>}
          <button onClick={isTesting ? stopTest : startTest} className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${isTesting ? 'bg-red-500/10 text-red-500' : 'bg-orbit-accent text-white shadow-lg shadow-orbit-accent/20'}`}>
            {isTesting ? t.micTestStop : t.micTestStart}
          </button>
        </div>
      </div>
      <div className="h-2 bg-orbit-800 rounded-full overflow-hidden border border-white/5 relative">
        <div className={`h-full transition-all duration-75 ${isSpeaking ? 'bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.5)]' : 'bg-orbit-accent'}`} style={{ width: `${level}%` }} />
        {thresholdPercent !== null && (
          <div className="absolute top-0 bottom-0 border-l-2 border-white/30 z-10" style={{ left: `${thresholdPercent}%` }} />
        )}
      </div>
      <div ref={audioContainerRef} className="hidden" />
    </div>
  );
};

export const SettingsModal: React.FC<{ lang: 'en' | 'ru'; user: User; onClose: () => void; onSave: (data: any) => void; onLogout: () => void; }> = ({ lang, user, onClose, onSave, onLogout }) => {
  const t = translations[lang];
  const [activeTab, setActiveTab] = useState<'profile' | 'inventory' | 'progression' | 'achievements' | 'stats' | 'audio' | 'keybinds' | 'appearance' | 'language'>('profile');
  const [inventoryCat, setInventoryCat] = useState<'all' | 'frame' | 'banner' | 'badge'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recordingKey, setRecordingKey] = useState<'ptt' | 'mute' | null>(null);
  const [devCode, setDevCode] = useState('');
  const [thresholdUI, setThresholdUI] = useState(normalizeThresholdDb(user.settings?.sensitivityThreshold));
  const thresholdCommitRef = useRef<number | null>(null);

  useEffect(() => {
    setThresholdUI(normalizeThresholdDb(user.settings?.sensitivityThreshold));
  }, [user.settings?.sensitivityThreshold]);
  
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const tabs = [
    { id: 'profile', label: t.userProfile, icon: <Icons.Users /> }, 
    { id: 'inventory', label: t.inventory, icon: <Icons.Briefcase /> }, 
    { id: 'progression', label: t.progression, icon: <Icons.Trophy /> }, 
    { id: 'achievements', label: t.achievements, icon: <Icons.Star /> }, 
    { id: 'stats', label: t.statistics, icon: <Icons.MessageSquare /> }, 
    { id: 'audio', label: t.voiceVideo, icon: <Icons.Mic /> }, 
    { id: 'keybinds', label: t.keybinds, icon: <Icons.Settings /> }, 
    { id: 'appearance', label: t.appearance, icon: <Icons.Hash /> }, 
    { id: 'language', label: t.language, icon: <Icons.MessageSquare /> }
  ];

  const handleUpdate = (key: string, value: any) => onSave({ [key]: value });
  
  const handleToggleBadge = async (badgeId: string) => { 
    const updatedUser = await backend.toggleBadge(user.id, badgeId); 
    if (updatedUser) {
      onSave(updatedUser); 
      sounds.playClick();
    }
  };
  
  useEffect(() => { 
    if (!recordingKey) return; 
    const handleKey = (e: KeyboardEvent) => { 
        e.preventDefault(); 
        if (recordingKey === 'ptt') handleUpdate('pushToTalkKey', e.key); 
        if (recordingKey === 'mute') handleUpdate('toggleMuteKey', e.key); 
        setRecordingKey(null); 
        sounds.playClick(); 
    }; 
    window.addEventListener('keydown', handleKey); 
    return () => window.removeEventListener('keydown', handleKey); 
  }, [recordingKey]);

  useEffect(() => {
    if (activeTab !== 'audio') return;
    const fetchDevices = async () => {
        try {
            if (navigator.mediaDevices.getUserMedia) {
                await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())).catch(() => {});
            }
            const devs = await navigator.mediaDevices.enumerateDevices();
            setDevices(devs);
        } catch (err) {
            console.error("Could not enumerate devices", err);
        }
    };
    fetchDevices();
    navigator.mediaDevices.addEventListener('devicechange', fetchDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', fetchDevices);
  }, [activeTab]);

  useEffect(() => {
    setThresholdUI(user.settings?.sensitivityThreshold ?? 40);
  }, [user.settings?.sensitivityThreshold]);

  useEffect(() => {
    return () => {
      if (thresholdCommitRef.current) {
        window.clearTimeout(thresholdCommitRef.current);
        thresholdCommitRef.current = null;
      }
    };
  }, []);
  
  const inputDevices = devices.filter(d => d.kind === 'audioinput');
  const outputDevices = devices.filter(d => d.kind === 'audiooutput');
  
  const formatTime = (seconds: number) => { 
    const h = Math.floor(seconds / 3600); 
    const m = Math.floor((seconds % 3600) / 60); 
    const parts = []; 
    if (h > 0) parts.push(`${h}${t.statsHours}`); 
    if (m > 0 || h > 0) parts.push(`${m}${t.statsMinutes}`); 
    if (parts.length === 0) return `0${t.statsMinutes}`; 
    return parts.join(' '); 
  };
  
  const filteredInventory = useMemo(() => { 
    const ownedItems = (user.inventory || []).map(id => backend.getShopItemById(id)).filter(Boolean) as ShopItem[]; 
    const badges = (user.badges || []); 
    let result: (ShopItem | Badge)[] = []; 
    if (inventoryCat === 'all') result = [...ownedItems, ...badges]; 
    else if (inventoryCat === 'frame') result = ownedItems.filter(i => i.type === 'FRAME'); 
    else if (inventoryCat === 'banner') result = ownedItems.filter(i => i.type === 'BANNER'); 
    else if (inventoryCat === 'badge') result = badges; 
    if (searchQuery.trim()) { 
      const q = searchQuery.toLowerCase(); 
      result = result.filter(item => { 
        const name = 'name' in item ? item.name : item.label; 
        return name.toLowerCase().includes(q); 
      }); 
    } 
    return result; 
  }, [user.inventory, user.badges, inventoryCat, searchQuery]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md animate-in fade-in">
      <div className="w-full max-w-5xl h-[85vh] bg-orbit-800 rounded-2xl shadow-2xl overflow-hidden flex border border-white/10">
        <div className="w-56 bg-orbit-900/50 p-6 flex flex-col border-r border-white/5">
          <div className="space-y-1 flex-1 overflow-y-auto custom-scrollbar">
            <h3 className="text-[10px] font-black text-gray-500 uppercase px-3 mb-2 tracking-widest">{lang === 'ru' ? 'НАСТРОЙКИ' : 'SETTINGS'}</h3>
            {tabs.map(tab => (
              <button 
                key={tab.id} 
                onClick={() => { setActiveTab(tab.id as any); setRecordingKey(null); }} 
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg transition-all ${activeTab === tab.id ? 'bg-orbit-accent text-white shadow-lg shadow-orbit-accent/20' : 'text-gray-400 hover:bg-orbit-700/50'}`}
              >
                <span className="scale-75 shrink-0">{tab.icon}</span>
                <span className="text-sm font-bold truncate">{tab.label}</span>
              </button>
            ))}
          </div>
          <div className="pt-6 border-t border-white/5 shrink-0">
            <button onClick={onLogout} className="w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors">
              <Icons.X />
              <span className="text-sm font-black uppercase tracking-tighter">{t.logout}</span>
            </button>
          </div>
        </div>
        
        <div className="flex-1 flex flex-col overflow-hidden bg-orbit-800/30">
          <div className="p-8 border-b border-white/5 flex justify-between items-center shrink-0">
            <h2 className="text-2xl font-black text-white uppercase tracking-tight">{tabs.find(t => t.id === activeTab)?.label}</h2>
          </div>
          
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <div className="max-w-3xl mx-auto px-10 pt-10 pb-20">
              {activeTab === 'progression' && (
                <div className="space-y-10">
                  <div className="bg-gradient-to-br from-orbit-accent/20 to-orbit-900 p-8 rounded-3xl border border-orbit-accent/20 shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-5 scale-[4] text-orbit-accent"><Icons.Trophy /></div>
                    <div className="relative z-10 flex justify-between items-end mb-6">
                      <div>
                        <div className="text-[10px] font-black text-orbit-accent uppercase tracking-[0.3em] mb-2">{t.battlePassTitle}</div>
                        <div className="text-5xl font-black text-white italic tracking-tighter">LVL {user.level}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] font-black text-gray-500 uppercase mb-1">{t.xpRemaining} LVL {user.level + 1}</div>
                        <div className="text-xl font-mono text-white font-bold">{Math.floor(backend.getXpForNextLevel(user.level) - user.xp)} XP</div>
                      </div>
                    </div>
                    <div className="h-5 bg-orbit-900 rounded-full border border-white/5 overflow-hidden shadow-inner p-1">
                      <div 
                        className="h-full bg-orbit-accent rounded-full shadow-[0_0_20px_rgba(99,102,241,0.7)] transition-all duration-1000 ease-out" 
                        style={{ width: `${(user.xp / backend.getXpForNextLevel(user.level)) * 100}%` }} 
                      />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6 flex items-center">
                      <span className="mr-2"><Icons.Star /></span>{t.rewards}
                    </h3>
                    <LevelRewards lang={lang} userLevel={user.level} />
                  </div>
                </div>
              )}
              
              {activeTab === 'stats' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-4">
                    {[
                      { label: t.statsTimeOnSite, val: formatTime(user.stats.totalTimeSeconds), icon: <Icons.Users /> }, 
                      { label: t.statsMessagesSent, val: user.stats.messagesSent, icon: <Icons.MessageSquare /> }, 
                      { label: t.statsVoiceTime, val: formatTime(user.stats.voiceTimeSeconds), icon: <Icons.Volume2 /> }
                    ].map((s, i) => (
                      <div key={i} className="p-6 rounded-2xl bg-orbit-900/50 border border-white/5 flex items-center justify-between group hover:border-orbit-accent/30 transition-colors">
                        <div>
                          <div className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1">{s.label}</div>
                          <div className="text-3xl font-black text-white tracking-tighter">{s.val}</div>
                        </div>
                        <div className="text-orbit-accent opacity-10 scale-[3] group-hover:opacity-20 transition-opacity">{s.icon}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'achievements' && (
                <div className="space-y-4">
                  {ACHIEVEMENTS.map(ach => { 
                    const isUnlocked = user.unlockedAchievementIds.includes(ach.id); 
                    const currentVal = user.stats[ach.statKey] || 0; 
                    const progress = Math.min(100, (currentVal / ach.targetValue) * 100); 
                    const localizedData = (t.achievementData as any)[ach.id] || { title: ach.title || ach.id, desc: ach.description }; 
                    return (
                      <div key={ach.id} className={`p-4 rounded-2xl border transition-all ${isUnlocked ? 'bg-orbit-accent/10 border-orbit-accent/40 shadow-lg' : 'bg-orbit-900/50 border-white/5 opacity-80'}`}>
                        <div className="flex items-center space-x-4">
                          <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-2xl ${isUnlocked ? 'bg-orbit-accent text-white shadow-xl shadow-orbit-accent/20' : 'bg-orbit-800 text-gray-600 grayscale'}`}>{ach.icon}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <h4 className={`font-bold ${isUnlocked ? 'text-white' : 'text-gray-400'}`}>{localizedData.title}</h4>
                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${isUnlocked ? 'bg-green-500 text-white' : 'bg-orbit-800 text-gray-500'}`}>
                                {isUnlocked ? t.unlocked : `${Math.floor(currentVal)} / ${ach.targetValue}`}
                              </span>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5 leading-tight">{localizedData.desc}</p>
                            <div className="mt-2 h-1.5 w-full bg-orbit-800 rounded-full overflow-hidden border border-white/5">
                              <div className={`h-full transition-all duration-1000 ${isUnlocked ? 'bg-orbit-accent shadow-[0_0_10px_rgba(99,102,241,0.5)]' : 'bg-gray-700'}`} style={{ width: `${progress}%` }} />
                            </div>
                            <div className="mt-2 flex items-center space-x-3 text-[10px] font-black uppercase tracking-widest text-gray-600">
                              <span className="flex items-center gap-1.5">{t.reward}: <Icons.Coin className="w-4 h-4 shrink-0" /><span className="text-yellow-500">{ach.rewardCoins} OC</span></span>
                              <span className="text-orbit-accent">✨ {ach.rewardXp} XP</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ); 
                  })}
                </div>
              )}

              {activeTab === 'inventory' && (
                <div className="space-y-6 relative">
                  <div className="sticky -top-10 z-30 pt-0 pb-6 bg-orbit-800/95 backdrop-blur-sm -mx-10 px-10 space-y-4 shadow-xl shadow-orbit-800/20 border-b border-white/5">
                    <div className="flex flex-wrap gap-2">
                      {[{ id: 'all', label: t.catAll }, { id: 'frame', label: t.catFrames }, { id: 'banner', label: t.catBanners }, { id: 'badge', label: t.catBadges }].map(cat => (
                        <button key={cat.id} onClick={() => setInventoryCat(cat.id as any)} className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${inventoryCat === cat.id ? 'bg-orbit-accent text-white shadow-lg shadow-orbit-accent/30' : 'bg-orbit-900 text-gray-500 hover:bg-orbit-700 hover:text-white'}`}>
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    <div className="relative group">
                      <input className="w-full bg-orbit-900 border border-white/5 rounded-xl p-3 pl-10 text-white outline-none focus:border-orbit-accent transition-all group-hover:border-white/10" placeholder={t.searchItems} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 scale-75"><Icons.Users /></div>
                    </div>
                  </div>
                  {filteredInventory.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                      {filteredInventory.map(item => { 
                        if ('icon' in item) return (<BadgeItemCard key={item.id} badge={item} isActive={user.activeBadgeIds?.includes(item.id) || false} onToggle={handleToggleBadge} lang={lang} t={t} />); 
                        else return (<InventoryItemCard key={item.id} item={item} user={user} onUpdate={handleUpdate} lang={lang} t={t} />); 
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-20 text-gray-600 bg-orbit-900/50 rounded-3xl border border-dashed border-white/5">
                      <div className="opacity-10 mb-4 scale-[2]"><Icons.Briefcase /></div>
                      <p className="font-bold text-sm">{t.noItems}</p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'profile' && (
                <div className="space-y-10">
                  <div className="flex items-start space-x-8">
                    <div className="relative group cursor-pointer shrink-0" onClick={() => avatarInputRef.current?.click()}>
                      <div className="w-32 h-32 rounded-full overflow-hidden border-8 border-orbit-900 bg-orbit-800 shadow-2xl relative z-10">
                        <img src={user.avatarUrl} className="w-full h-full object-cover" alt="" />
                      </div>
                      <div className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all scale-95 group-hover:scale-100 z-20">
                        <span className="text-[10px] font-black text-white uppercase tracking-widest">CHANGE</span>
                      </div>
                      <input type="file" ref={avatarInputRef} className="hidden" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const b = await processFile(f); handleUpdate('avatarUrl', b); } }} />
                    </div>
                    <div className="flex-1 space-y-6 pt-2">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase block tracking-widest">{t.displayName}</label>
                        <input className="w-full bg-orbit-900 border border-orbit-700 rounded-xl p-3 text-white font-bold outline-none focus:border-orbit-accent transition-all shadow-inner" value={user.settings?.nickname || user.username} onChange={(e) => handleUpdate('nickname', e.target.value)} />
                      </div>
                      <div className="bg-orbit-900/40 p-4 rounded-xl border border-white/5 inline-flex items-center space-x-4 shadow-lg">
                        <Icons.Coin className="w-8 h-8 shrink-0 shadow-md" />
                        <div className="flex flex-col leading-none">
                          <span className="text-xl tracking-tight text-yellow-500 font-black">{user.coins.toLocaleString()}</span>
                          <span className="text-[10px] text-gray-500 uppercase font-black tracking-widest mt-1">Orbit Coins</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'audio' && (
                <div className="space-y-8">
                  <div className="grid grid-cols-2 gap-6">
                    <div>
                        <label className="text-[10px] font-black text-gray-500 uppercase block mb-2 tracking-widest">{t.inputDevice}</label>
                        <select 
                            className="w-full bg-orbit-900 border border-orbit-700 rounded-xl p-4 text-white font-medium outline-none focus:border-orbit-accent transition-all appearance-none"
                            value={user.settings?.microphoneId || 'default'}
                            onChange={(e) => handleUpdate('microphoneId', e.target.value)}
                        >
                            <option value="default">Default Device</option>
                            {inputDevices.map(d => (
                                <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${d.deviceId.substring(0, 5)}...`}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="text-[10px] font-black text-gray-500 uppercase block mb-2 tracking-widest">{t.outputDevice}</label>
                        <select 
                            className="w-full bg-orbit-900 border border-orbit-700 rounded-xl p-4 text-white font-medium outline-none focus:border-orbit-accent transition-all appearance-none"
                            value={user.settings?.audioOutputId || 'default'}
                            onChange={(e) => handleUpdate('audioOutputId', e.target.value)}
                        >
                            <option value="default">Default Device</option>
                            {outputDevices.map(d => (
                                <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${d.deviceId.substring(0, 5)}...`}</option>
                            ))}
                        </select>
                    </div>
                  </div>
                  <div className="bg-orbit-900/50 p-6 rounded-2xl border border-white/5 flex items-center justify-between">
                    <div className="flex flex-col"><span className="text-xs font-bold text-white uppercase tracking-widest">{t.noiseSuppression}</span><span className="text-[10px] text-gray-500 mt-1">Reduces background noise for clearer audio.</span></div>
                    <label className="flex items-center space-x-2 cursor-pointer group">
                      <input type="checkbox" className="hidden" checked={user.settings?.noiseSuppression} onChange={e => handleUpdate('noiseSuppression', e.target.checked)} />
                      <div className={`w-12 h-6 rounded-full transition-colors relative ${user.settings?.noiseSuppression ? 'bg-green-500' : 'bg-gray-700'}`}>
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-md ${user.settings?.noiseSuppression ? 'left-7' : 'left-1'}`} />
                      </div>
                    </label>
                  </div>
                  <div className="bg-orbit-900/50 p-6 rounded-2xl border border-white/5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div><div className="text-xs font-bold text-white uppercase tracking-widest">{t.autoSensitivity}</div><div className="text-[10px] text-gray-500 mt-1">{t.autoSensitivityDesc}</div></div>
                      <label className="flex items-center space-x-2 cursor-pointer group">
                        <input type="checkbox" className="hidden" checked={user.settings?.autoSensitivity} onChange={e => handleUpdate('autoSensitivity', e.target.checked)} />
                        <div className={`w-12 h-6 rounded-full transition-colors relative ${user.settings?.autoSensitivity ? 'bg-green-500' : 'bg-gray-700'}`}>
                          <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-md ${user.settings?.autoSensitivity ? 'left-7' : 'left-1'}`} />
                        </div>
                      </label>
                    </div>
                    {!user.settings?.autoSensitivity && (
                      <div className="space-y-2 pt-2 animate-in slide-in-from-top-2">
                        <div className="flex justify-between text-[10px] font-black text-gray-500 uppercase"><span>{t.manualSensitivity}</span><span className="text-white">{thresholdUI} dB</span></div>
                        <input
                          type="range"
                          min="-80"
                          max="-20"
                          step="1"
                          value={thresholdUI}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setThresholdUI(next);
                            if (thresholdCommitRef.current) window.clearTimeout(thresholdCommitRef.current);
                            thresholdCommitRef.current = window.setTimeout(() => {
                              handleUpdate('sensitivityThreshold', next);
                              thresholdCommitRef.current = null;
                            }, 280);
                          }}
                          onMouseUp={() => {
                            if (thresholdCommitRef.current) window.clearTimeout(thresholdCommitRef.current);
                            handleUpdate('sensitivityThreshold', thresholdUI);
                            thresholdCommitRef.current = null;
                          }}
                          onPointerUp={() => {
                            if (thresholdCommitRef.current) window.clearTimeout(thresholdCommitRef.current);
                            handleUpdate('sensitivityThreshold', thresholdUI);
                            thresholdCommitRef.current = null;
                          }}
                          onTouchEnd={() => {
                            if (thresholdCommitRef.current) window.clearTimeout(thresholdCommitRef.current);
                            handleUpdate('sensitivityThreshold', thresholdUI);
                            thresholdCommitRef.current = null;
                          }}
                          className="w-full h-1.5 bg-orbit-800 rounded-lg appearance-none cursor-pointer accent-orbit-accent"
                        />
                      </div>
                    )}
                  </div>
                  <MicTest lang={lang} threshold={!user.settings?.autoSensitivity ? normalizeThresholdDb(user.settings?.sensitivityThreshold) : undefined} microphoneId={user.settings?.microphoneId} audioOutputId={user.settings?.audioOutputId} />
                </div>
              )}

              {activeTab === 'keybinds' && (
                <div className="space-y-4">
                  {[{ id: 'ptt', label: t.pushToTalk, desc: t.pttDesc, key: user.settings?.pushToTalkKey }, { id: 'mute', label: t.toggleMute, desc: t.muteDesc, key: user.settings?.toggleMuteKey }].map(kb => (
                    <div key={kb.id} className="bg-orbit-900/50 p-6 rounded-2xl border border-white/5 flex items-center justify-between group hover:border-orbit-accent/30 transition-all">
                      <div><div className="font-black text-white uppercase tracking-tighter">{kb.label}</div><div className="text-xs text-gray-500 mt-1">{kb.desc}</div></div>
                      <button onClick={() => setRecordingKey(kb.id as any)} className={`min-w-[140px] px-6 py-4 rounded-xl border-2 font-mono text-sm font-black uppercase tracking-widest transition-all ${recordingKey === kb.id ? t.pressKey : (kb.key || 'Not Set')} ${recordingKey === kb.id ? 'border-orbit-accent text-orbit-accent shadow-lg' : 'border-orbit-700 text-gray-400 hover:border-white hover:text-white'}`}>
                        {recordingKey === kb.id ? t.pressKey : (kb.key || 'Not Set')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'appearance' && (
                <div className="space-y-8">
                  <div className="grid grid-cols-3 gap-4">
                    {['dark', 'light', 'midnight'].map(theme => (
                      <button key={theme} onClick={() => handleUpdate('theme', theme)} className={`p-6 rounded-2xl border-2 transition-all group ${user.settings?.theme === theme ? 'border-orbit-accent bg-orbit-accent/10' : 'border-orbit-700 bg-orbit-900 hover:border-orbit-600'}`}>
                        <div className="w-full h-8 bg-current opacity-10 rounded-lg mb-3 group-hover:opacity-20 transition-opacity" />
                        <div className="font-black uppercase tracking-widest text-[10px] text-white">{t[theme as 'dark' | 'light' | 'midnight']}</div>
                      </button>
                    ))}
                  </div>
                  
                  <div className="flex items-center justify-between p-6 bg-orbit-900/50 rounded-2xl border border-white/5">
                    <div><div className="font-black text-white uppercase tracking-widest text-xs">{t.soundEnabled}</div><div className="text-xs text-gray-500 mt-1">{t.soundEnabledDesc}</div></div>
                    <button onClick={() => handleUpdate('soundEnabled', !user.settings?.soundEnabled)} className={`w-14 h-8 rounded-full relative transition-all shadow-inner ${user.settings?.soundEnabled ? 'bg-orbit-accent' : 'bg-gray-700'}`}><div className={`absolute top-1 w-6 h-6 bg-white rounded-full transition-all shadow-md ${user.settings?.soundEnabled ? 'left-7' : 'left-1'}`} /></button>
                  </div>

                  {/* Developer Mode with Code Activation */}
                  <div className="space-y-4">
                    {user.isDeveloper ? (
                      <div className="flex items-center justify-between p-6 bg-orbit-900/50 rounded-2xl border border-orbit-accent/40 shadow-lg animate-in zoom-in-95">
                        <div className="flex flex-col">
                           <div className="font-black text-orbit-accent uppercase tracking-widest text-xs">{t.devModeActive}</div>
                           <div className="text-[10px] text-gray-500 mt-1">{t.devModeActiveDesc}</div>
                        </div>
                        <button 
                          onClick={() => { handleUpdate('isDeveloper', false); sounds.playLeave(); }} 
                          className="px-4 py-2 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded-lg transition-all text-xs font-black uppercase tracking-widest"
                        >
                          {t.devCodeDeactivate}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col p-6 bg-orbit-900/50 rounded-2xl border border-white/5 space-y-4">
                        <div className="flex flex-col">
                           <div className="font-black text-white uppercase tracking-widest text-xs">{t.developerMode}</div>
                           <div className="text-[10px] text-gray-500 mt-1">{t.developerModeDesc}</div>
                        </div>
                        <div className="flex space-x-2">
                           <input 
                              type="password"
                              placeholder={t.devCodePlaceholder}
                              className="flex-1 bg-orbit-800 border border-orbit-700 rounded-xl px-4 py-2 text-white outline-none focus:border-orbit-accent transition-all text-sm font-mono tracking-widest"
                              value={devCode}
                              onChange={e => setDevCode(e.target.value)}
                           />
                           <button 
                              onClick={() => {
                                if (devCode === 'Admin') {
                                  handleUpdate('isDeveloper', true);
                                  setDevCode('');
                                  sounds.playJoin();
                                } else {
                                  alert(t.invalidDevCode);
                                }
                              }}
                              className="px-6 py-2 bg-orbit-accent text-white font-black rounded-xl hover:bg-orbit-accentHover transition-colors uppercase text-xs tracking-widest shadow-lg shadow-orbit-accent/20"
                           >
                              {t.devCodeActivate}
                           </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'language' && (
                <div className="grid grid-cols-2 gap-4">
                  {['en', 'ru'].map(l => (
                    <button key={l} onClick={() => handleUpdate('language', l)} className={`p-8 rounded-2xl border-2 font-black uppercase tracking-[0.2em] text-xs transition-all ${user.settings?.language === l ? 'border-orbit-accent bg-orbit-accent/10 text-white' : 'border-orbit-700 bg-orbit-900 text-gray-500 hover:border-orbit-600'}`}>
                      {l === 'en' ? 'English' : 'Русский'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        
        <button onClick={onClose} className="absolute top-8 right-8 flex flex-col items-center group z-[110]">
          <div className="w-12 h-12 rounded-full border-2 border-gray-700 flex items-center justify-center text-gray-500 group-hover:text-white group-hover:border-white transition-all transform group-hover:rotate-90"><Icons.X /></div>
          <span className="text-[10px] font-black text-gray-500 group-hover:text-white uppercase tracking-widest mt-2">{t.esc}</span>
        </button>
      </div>
    </div>
  );
};

export const NewsPostModal: React.FC<{
  lang: 'en' | 'ru';
  currentUser: User | null;
  post?: NewsPost;
  onClose: () => void;
  onSave: (data: { title: string; body: string; images: string[]; pinned?: boolean; published?: boolean }) => void;
}> = ({ lang, currentUser, post, onClose, onSave }) => {
  const [title, setTitle] = useState(post?.title || '');
  const [body, setBody] = useState(post?.body || '');
  const [pinned, setPinned] = useState(Boolean(post?.pinned));
  const [images, setImages] = useState<string[]>(post?.images || []);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDev = Boolean(currentUser?.isDeveloper);
  const maxFiles = 10;
  const resolveImageUrl = (url: string) => {
    if (!url) return url;
    if (url.startsWith('http') || url.startsWith('data:')) return url;
    const v = import.meta.env as any;
    const base =
      (v.VITE_API_URL as string | undefined) ||
      (v.VITE_API_BASE_URL as string | undefined) ||
      (v.VITE_SIGNALING_URL as string | undefined) ||
      (v.VITE_SOCKET_URL as string | undefined) ||
      '';
    if (!base || !String(base).trim()) return url;
    return `${String(base).replace(/\/$/, '')}${url}`;
  };

  useEffect(() => {
    setTitle(post?.title || '');
    setBody(post?.body || '');
    setPinned(Boolean(post?.pinned));
    setImages(post?.images || []);
  }, [post]);

  const handleFiles = async (files: File[]) => {
    if (!isDev) return;
    const remaining = maxFiles - images.length;
    if (remaining <= 0) {
      alert(lang === 'ru' ? 'Максимум 10 изображений.' : 'Max 10 images.');
      return;
    }
    const filtered = files.filter((f) => f.type.startsWith('image/')).slice(0, remaining);
    if (filtered.length === 0) return;
    const tooLarge = filtered.find((f) => f.size > 10 * 1024 * 1024);
    if (tooLarge) {
      alert(lang === 'ru' ? 'Файл слишком большой.' : 'File too large.');
      return;
    }
    setIsUploading(true);
    try {
      const urls = await backend.uploadNewsImages(filtered);
      setImages((prev) => [...prev, ...urls]);
    } catch (err) {
      console.error('[NewsPostModal] upload failed:', err);
      alert(lang === 'ru' ? 'Не удалось загрузить изображения.' : 'Failed to upload images.');
    } finally {
      setIsUploading(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageItem = Array.from(items).find((item) => item.kind === 'file' && item.type.startsWith('image/'));
    if (!imageItem) return;
    const blob = imageItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    const ext = blob.type.split('/')[1] || 'png';
    const file = new File([blob], `paste-${Date.now()}.${ext}`, { type: blob.type });
    await handleFiles([file]);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    await handleFiles(files);
  };

  const handleSave = () => {
    if (!title.trim()) {
      alert(lang === 'ru' ? 'Введите заголовок.' : 'Title is required.');
      return;
    }
    onSave({
      title: title.trim(),
      body: body.trim(),
      images,
      pinned
    });
  };

  return (
    <Modal
      onClose={onClose}
      title={lang === 'ru' ? (post ? 'Редактировать пост' : 'Новый пост') : (post ? 'Edit post' : 'New post')}
    >
      <div
        className="space-y-4"
        onPaste={handlePaste}
      >
        <div>
          <label className="block text-xs font-black text-gray-500 uppercase mb-2 tracking-widest">
            {lang === 'ru' ? 'Заголовок' : 'Title'}
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-orbit-900 text-white px-4 py-3 rounded-xl border border-orbit-700 focus:border-orbit-accent outline-none transition-all"
            placeholder={lang === 'ru' ? 'Введите заголовок' : 'Enter a title'}
          />
        </div>
        <div>
          <label className="block text-xs font-black text-gray-500 uppercase mb-2 tracking-widest">
            {lang === 'ru' ? 'Текст' : 'Body'}
          </label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            className="w-full bg-orbit-900 text-white px-4 py-3 rounded-xl border border-orbit-700 focus:border-orbit-accent outline-none transition-all resize-none"
            placeholder={lang === 'ru' ? 'Описание новости' : 'News description'}
          />
        </div>

        <div className="flex items-center space-x-2">
          <input
            id="news-pin"
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
          />
          <label htmlFor="news-pin" className="text-xs text-gray-300">
            {lang === 'ru' ? 'Закрепить' : 'Pin'}
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-black text-gray-500 uppercase tracking-widest">
              {lang === 'ru' ? 'Изображения' : 'Images'}
            </label>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || !isDev}
              className="text-xs font-black uppercase tracking-widest text-orbit-accent hover:text-white transition-colors disabled:opacity-40"
            >
              {lang === 'ru' ? 'Добавить' : 'Add'}
            </button>
          </div>

          <div
            className={`border border-dashed rounded-xl p-4 text-center text-xs text-gray-400 transition-colors ${isDragging ? 'border-orbit-accent bg-orbit-900/70' : 'border-orbit-700'}`}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            {lang === 'ru'
              ? 'Перетащите изображения сюда или используйте Ctrl+V'
              : 'Drop images here or paste with Ctrl+V'}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const files = Array.from(e.target.files || []);
              await handleFiles(files);
              e.target.value = '';
            }}
          />

          {images.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {images.map((url, idx) => (
                <div key={`${url}-${idx}`} className="relative rounded-lg overflow-hidden border border-white/10">
                  <img src={resolveImageUrl(url)} alt="news" className="w-full h-20 object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 bg-black/70 text-white rounded-full p-1 hover:bg-red-500 transition-colors"
                    title={lang === 'ru' ? 'Удалить' : 'Remove'}
                  >
                    <Icons.X />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end space-x-2 pt-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg bg-orbit-900 text-gray-400 hover:text-white transition-colors">
            {lang === 'ru' ? 'Отмена' : 'Cancel'}
          </button>
          <button onClick={handleSave} disabled={!isDev || isUploading} className="px-4 py-2 rounded-lg bg-orbit-accent text-white font-black uppercase tracking-widest text-xs disabled:opacity-50">
            {lang === 'ru' ? 'Сохранить' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
