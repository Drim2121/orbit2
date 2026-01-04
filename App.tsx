
import React, { useState, useEffect, useCallback } from 'react';
import { backend } from './services/backend';
import { ServerList } from './components/ServerList';
import { ChannelList } from './components/ChannelList';
import { ChatArea } from './components/ChatArea';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VoiceStage } from './components/VoiceStage';
import { FriendsView } from './components/FriendsView';
import { ShopView } from './components/ShopView';
import { NewsView } from './components/NewsView';
import { MemberSidebar } from './components/MemberSidebar';
import { CreateServerModal, CreateChannelModal, SettingsModal, EditServerModal, InviteModal, UserProfileModal, EditChannelModal } from './components/Modals';
import { AuthState, Channel, ChannelType, Server, User, Achievement } from './types';
import { Icons } from './components/Icons';
import { translations } from './translations';
import { sounds } from './services/soundService';
import { formatLastSeen } from './utils/dateUtils';

const AchievementNotification: React.FC<{ lang: 'en' | 'ru', achievement: Achievement, onClose: () => void }> = ({ lang, achievement, onClose }) => {
  const t = translations[lang];
  const localized = (t.achievementData as any)[achievement.id] || { title: achievement.title, desc: achievement.description };

  useEffect(() => {
    const timer = setTimeout(onClose, 6000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div className="fixed top-6 right-6 z-[200] w-80 bg-orbit-800 border-2 border-orbit-accent rounded-2xl shadow-2xl overflow-hidden animate-in slide-in-from-right-10 fade-in duration-500 cursor-pointer group" onClick={onClose}>
      <div className="absolute inset-0 bg-orbit-accent/5 pointer-events-none group-hover:bg-orbit-accent/10 transition-colors" />
      <div className="relative p-4 flex items-center space-x-4">
        <div className="w-14 h-14 rounded-xl bg-orbit-accent flex items-center justify-center text-3xl shadow-lg shadow-orbit-accent/30 animate-bounce">
          {achievement.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] font-black text-orbit-accent uppercase tracking-widest mb-0.5">{t.achievementUnlocked}</div>
          <h4 className="text-sm font-bold text-white truncate">{localized.title}</h4>
          <p className="text-[10px] text-gray-500 truncate">{localized.desc}</p>
          <div className="mt-1.5 flex items-center space-x-2">
            <span className="text-[10px] font-bold text-yellow-500 flex items-center gap-1.5">
              <Icons.Coin className="w-3.5 h-3.5" /> +{achievement.rewardCoins}
            </span>
            <span className="text-[10px] font-bold text-orbit-accent">✨ +{achievement.rewardXp} XP</span>
          </div>
        </div>
        <button className="text-gray-600 hover:text-white transition-colors" onClick={(e) => { e.stopPropagation(); onClose(); }}>
          <Icons.X />
        </button>
      </div>
      <div className="h-1 bg-orbit-accent w-full animate-shrink-width origin-left" style={{ animationDuration: '6s' }} />
    </div>
  );
};

function App() {
  const [auth, setAuth] = useState<AuthState>({ user: null, isAuthenticated: false, isLoading: true });
  const [isRegistering, setIsRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  
  const [servers, setServers] = useState<Server[]>([]);
  const [dmChannels, setDmChannels] = useState<Channel[]>([]);
  const [serverMembers, setServerMembers] = useState<User[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | 'me'>('me');
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [pendingJump, setPendingJump] = useState<{ channelId: string; messageId: string } | null>(null);

  const [isPushToTalkActive, setIsPushToTalkActive] = useState(false);
  const [isMutedManually, setIsMutedManually] = useState(false);

  // Modals & Notifications
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showEditServer, setShowEditServer] = useState<Server | null>(null);
  const [showInviteModal, setShowInviteModal] = useState<Server | null>(null);
  const [showCreateChannel, setShowCreateChannel] = useState<{ type: ChannelType } | null>(null);
  const [showEditChannel, setShowEditChannel] = useState<Channel | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<User | null>(null);
  const [unlockedAchievement, setUnlockedAchievement] = useState<Achievement | null>(null);
  const [showPublicNews, setShowPublicNews] = useState(false);

  const lang = auth.user?.settings?.language || 'ru';
  const t = translations[lang];

  const refreshUserData = async () => {
    if (auth.user) {
      const u = await backend.getUserById(auth.user.id);
      if (u) {
        setAuth(prev => ({ ...prev, user: u }));
        const dms = await backend.getDirectMessageChannels(u.id);
        setDmChannels(dms);
        const srvs = await backend.getServers(u.id);
        setServers(srvs);
        sounds.isEnabled = u.settings?.soundEnabled ?? true;
        
        if (activeServerId !== 'me') {
          const members = await backend.getServerMembers(activeServerId);
          setServerMembers(members);
        }
      }
    }
  };

  // Initial session restoration
  useEffect(() => {
    const resumeSession = async () => {
      const storedUid = localStorage.getItem('orbit_session_uid');
      if (storedUid) {
        try {
          const user = await backend.sessionResume(storedUid);
          if (user) {
            setAuth({ user, isAuthenticated: true, isLoading: false });
          } else {
            setAuth(prev => ({ ...prev, isLoading: false }));
          }
        } catch (e) {
          setAuth(prev => ({ ...prev, isLoading: false }));
        }
      } else {
        setAuth(prev => ({ ...prev, isLoading: false }));
      }
    };
    resumeSession();
  }, []);

  useEffect(() => {
    if (auth.user?.settings?.theme) {
      const theme = auth.user.settings.theme;
      document.body.className = theme === 'dark' ? '' : `theme-${theme}`;
    } else {
      document.body.className = '';
    }
  }, [auth.user?.settings?.theme]);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user?.settings) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      const pttKey = auth.user?.settings?.pushToTalkKey?.toLowerCase() || 'v';
      const muteKey = auth.user?.settings?.toggleMuteKey?.toLowerCase() || 'm';
      if (e.key.toLowerCase() === pttKey) setIsPushToTalkActive(true);
      if (e.key.toLowerCase() === muteKey) {
        setIsMutedManually(prev => !prev);
        sounds.playClick();
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const pttKey = auth.user?.settings?.pushToTalkKey?.toLowerCase() || 'v';
      if (e.key.toLowerCase() === pttKey) setIsPushToTalkActive(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [auth.isAuthenticated, auth.user?.id, auth.user?.settings]);

  useEffect(() => {
    if (auth.isAuthenticated && auth.user) {
      refreshUserData();
      if (backend.setCurrentUser) {
        backend.setCurrentUser(auth.user);
      }
      const unsub = backend.subscribe('serversUpdated', () => {
        refreshUserData();
      });
      const unsubAchievement = backend.subscribe('achievementUnlocked', ({ userId, achievement }: { userId: string, achievement: Achievement }) => {
        if (userId === auth.user?.id) {
          setUnlockedAchievement(null); // Clear existing if any
          setTimeout(() => {
            setUnlockedAchievement(achievement);
            sounds.playAchievement();
          }, 100);
        }
      });
      return () => {
        unsub();
        unsubAchievement();
      };
    }
  }, [auth.isAuthenticated, auth.user?.id, activeServerId]);

  useEffect(() => {
    if (activeServerId !== 'me') {
      backend.getServerMembers(activeServerId).then(setServerMembers);
    } else {
      setServerMembers([]);
    }
  }, [activeServerId, servers]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    setError(null);
    setAuth(prev => ({ ...prev, isLoading: true }));
    try {
      let user;
      if (isRegistering) {
        user = await backend.register(username, password);
      } else {
        user = await backend.login(username, password);
      }
      localStorage.setItem('orbit_session_uid', user.id);
      setAuth({ user, isAuthenticated: true, isLoading: false });
      sounds.playJoin();
    } catch (err: any) {
      setAuth(prev => ({ ...prev, isLoading: false }));
      if (err.message === 'INVALID_PASSWORD') setError(translations[isRegistering ? 'en' : 'en'].invalidPassword); 
      else if (err.message === 'USER_NOT_FOUND' || err.message === 'USER_EXISTS') {
        const langCode = isRegistering ? 'en' : 'en';
        setError(err.message === 'USER_EXISTS' ? translations[langCode].userExists : translations[langCode].authError);
      }
      else setError("Auth failed");
    }
  };

  const handleLogout = () => {
    sounds.playLeave();
    if (auth.user) backend.logout(auth.user.id);
    localStorage.removeItem('orbit_session_uid');
    setAuth({ user: null, isAuthenticated: false, isLoading: false });
    setActiveServerId('me');
    setActiveChannelId(null);
    setActiveVoiceChannelId(null);
    setShowSettings(false);
    document.body.className = '';
  };

  const handleCreateServer = async (name: string, iconUrl?: string) => {
    if (!auth.user) return;
    const server = await backend.createServer(auth.user.id, name);
    if (iconUrl) {
      await backend.updateServer(server.id, { iconUrl });
    }
    setActiveServerId(server.id);
    const firstText = server.channels.find(c => c.type === ChannelType.TEXT);
    setActiveChannelId(firstText ? firstText.id : (server.channels[0]?.id || null));
    setShowCreateServer(false);
    sounds.playJoin();
  };

  const handleDeleteServer = async (serverId: string) => {
    if (!auth.user) return;
    if (window.confirm(t.confirmDelete)) {
      await backend.deleteServer(serverId, auth.user.id);
      setActiveServerId('me');
      setActiveChannelId(null);
      setShowEditServer(null);
      await refreshUserData();
      sounds.playClick();
    }
  };

  const handleLeaveServer = async (serverId: string) => {
    if (!auth.user) return;
    const server = servers.find((s) => s.id === serverId);
    if (!server) return;
    if (server.ownerId === auth.user.id) {
      alert(lang === 'ru' ? 'Владелец не может выйти из сервера.' : 'Owner cannot leave the server.');
      return;
    }
    try {
      if (activeVoiceChannelId && server.channels.some((c) => c.id === activeVoiceChannelId)) {
        backend.leaveVoiceChannel(auth.user.id);
        setActiveVoiceChannelId(null);
      }
      await backend.leaveServer(serverId, auth.user.id);
      if (activeServerId === serverId) {
        setActiveServerId('me');
        setActiveChannelId('friends');
      }
      setShowEditServer(null);
      await refreshUserData();
      sounds.playClick();
    } catch (err: any) {
      if (err?.message === 'OWNER_CANNOT_LEAVE') {
        alert(lang === 'ru' ? 'Владелец не может выйти из сервера.' : 'Owner cannot leave the server.');
      } else {
        console.error('[App] leaveServer failed:', err);
        alert(lang === 'ru' ? 'Не удалось выйти из сервера.' : 'Failed to leave server.');
      }
    }
  };

  const handleUpdateServer = async (serverId: string, data: Partial<Server>) => {
    await backend.updateServer(serverId, data);
    setShowEditServer(null);
    sounds.playClick();
  };

  const handleInviteUser = async (serverId: string, targetUserId: string) => {
    if (!auth.user) return;
    await backend.inviteUserToServer(serverId, targetUserId, auth.user.id);
    sounds.playClick();
  };

  const handleInviteByUsername = async (serverId: string, username: string) => {
    if (!auth.user) return;
    await backend.inviteUserByUsername(serverId, username, auth.user.id);
  };

  const handleCreateChannel = async (name: string) => {
    if (!activeServerId || activeServerId === 'me' || !showCreateChannel) return;
    const channel = await backend.createChannel(activeServerId, name, showCreateChannel.type);
    setActiveChannelId(channel.id);
    if (showCreateChannel.type === ChannelType.VOICE) {
       if (auth.user) backend.joinVoiceChannel(channel.id, auth.user.id);
       setActiveVoiceChannelId(channel.id);
    }
    setShowCreateChannel(null);
    sounds.playJoin();
  };

  const handleUpdateChannel = async (id: string, name: string) => {
    if (activeServerId === 'me') return;
    await backend.updateChannel(activeServerId, id, name);
    setShowEditChannel(null);
    sounds.playClick();
  }

  const handleDeleteChannel = async (id: string) => {
    if (activeServerId === 'me') return;
    await backend.deleteChannel(activeServerId, id);
    if (activeChannelId === id) setActiveChannelId(null);
    if (activeVoiceChannelId === id) {
      if (auth.user) backend.leaveVoiceChannel(auth.user.id);
      setActiveVoiceChannelId(null);
    }
    setShowEditChannel(null);
    sounds.playClick();
  }

  const handleAddFriend = async (target: string) => {
    if (!auth.user) return;
    try {
      await backend.addFriend(auth.user.id, target);
      await refreshUserData();
      sounds.playClick();
    } catch (err) { alert("User not found!"); }
  };

  const handleUpdateUser = async (data: any) => {
    if (!auth.user) return;
    const updatedUser = await backend.updateUser(auth.user.id, data);
    setAuth(prev => ({ ...prev, user: updatedUser }));
    if (data.soundEnabled !== undefined) sounds.isEnabled = data.soundEnabled;
  };

  const activeServer = activeServerId === 'me' ? null : servers.find(s => s.id === activeServerId);
  const activeChannel = activeServer ? activeServer.channels.find(c => c.id === activeChannelId) : dmChannels.find(c => c.id === activeChannelId);
  const voiceChannel = activeVoiceChannelId ? (servers.flatMap(s => s.channels).find(c => c.id === activeVoiceChannelId) || dmChannels.find(c => c.id === activeVoiceChannelId)) : null;

  const selectServer = (id: string) => {
    setActiveServerId(id);
    if (id === 'me') {
      setActiveChannelId('friends');
    } else {
      const server = servers.find(s => s.id === id);
      if (server) {
        const firstText = server.channels.find(c => c.type === ChannelType.TEXT);
        setActiveChannelId(firstText ? firstText.id : (server.channels[0]?.id || null));
      } else {
        setActiveChannelId(null);
      }
    }
    sounds.playClick();
  };

  const selectChannel = (c: Channel) => {
    setActiveChannelId(c.id);
    if (c.type === ChannelType.VOICE) {
      if (activeVoiceChannelId !== c.id) {
         if (auth.user && activeVoiceChannelId) backend.leaveVoiceChannel(auth.user.id);
         if (auth.user) backend.joinVoiceChannel(c.id, auth.user.id);
         setActiveVoiceChannelId(c.id);
         sounds.playJoin();
      }
    } else {
       sounds.playClick();
    }
  };

  const openChannelById = (channelId: string) => {
    const server = servers.find((s) => s.channels.some((c) => c.id === channelId));
    if (server) {
      setActiveServerId(server.id);
      setActiveChannelId(channelId);
      return;
    }
    const dm = dmChannels.find((c) => c.id === channelId);
    if (dm) {
      setActiveServerId('me');
      setActiveChannelId(dm.id);
    }
  };

  const handleLeaveVoice = () => {
    if (auth.user) backend.leaveVoiceChannel(auth.user.id);
    setActiveVoiceChannelId(null);
    sounds.playLeave();

    if (activeChannel?.type === ChannelType.VOICE) {
      if (activeServer) {
        const firstTextChannel = activeServer.channels.find(c => c.type === ChannelType.TEXT);
        setActiveChannelId(firstTextChannel?.id || null);
      } else {
        setActiveChannelId('friends');
      }
    }
  };

  if (auth.isLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-orbit-900">
        <div className="w-12 h-12 border-4 border-orbit-accent border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    const loginT = translations.ru; 
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[url('https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=2072&auto=format&fit=crop')] bg-cover bg-center">
        <div className="absolute inset-0 bg-orbit-900/80 backdrop-blur-sm"></div>
        <div className="glass-panel p-8 rounded-2xl w-full max-w-md relative z-10 shadow-2xl border border-white/10 animate-in zoom-in-95 duration-500">
          <div className="text-center mb-8">
            <h1 className="text-5xl font-black text-white mb-2 tracking-tighter">ORBIT</h1>
            <p className="text-gray-400 font-medium italic">{loginT.loginTitle}</p>
          </div>
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-black text-gray-500 uppercase mb-2 tracking-widest">{loginT.loginLabel}</label>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full bg-orbit-900 text-white px-4 py-3 rounded-xl border border-orbit-700 focus:border-orbit-accent outline-none transition-all placeholder:text-gray-500" placeholder={loginT.loginPlaceholder} autoFocus />
            </div>
            <div>
              <label className="block text-xs font-black text-gray-500 uppercase mb-2 tracking-widest">{loginT.passwordLabel}</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full bg-orbit-900 text-white px-4 py-3 rounded-xl border border-orbit-700 focus:border-orbit-accent outline-none transition-all placeholder:text-gray-500" placeholder={loginT.passwordPlaceholder} />
            </div>
            
            {error && <div className="text-red-500 text-xs font-bold animate-pulse">{error}</div>}

            <button disabled={auth.isLoading} className="w-full bg-orbit-accent hover:bg-orbit-accentHover text-white font-black py-4 rounded-xl transition-all transform active:scale-[0.98] disabled:opacity-50 shadow-xl shadow-orbit-accent/20 mt-2">
              {auth.isLoading ? '...' : (isRegistering ? loginT.registerButton : loginT.loginButton)}
            </button>
            
            <div className="text-center mt-4">
               <button 
                type="button"
                onClick={() => { setIsRegistering(!isRegistering); setError(null); }}
                className="text-gray-400 hover:text-white text-xs font-bold transition-colors"
               >
                 {isRegistering ? loginT.haveAccount : loginT.needAccount}
               </button>
            </div>
            <div className="text-center mt-2">
              <button
                type="button"
                onClick={() => setShowPublicNews(true)}
                className="text-orbit-accent hover:text-white text-xs font-bold transition-colors"
              >
                {lang === 'ru' ? 'Новости' : 'News'}
              </button>
            </div>
          </form>
        </div>
        {showPublicNews && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <div className="relative w-full max-w-5xl h-[80vh] bg-orbit-800 rounded-2xl shadow-2xl overflow-hidden border border-white/10">
              <button
                onClick={() => setShowPublicNews(false)}
                className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors z-10"
                title={lang === 'ru' ? 'Закрыть' : 'Close'}
              >
                <Icons.X />
              </button>
              <NewsView lang={lang} currentUser={null} />
            </div>
          </div>
        )}
      </div>
    );
  }

  const userFrame = auth.user?.activeFrameId ? backend.getShopItemById(auth.user.activeFrameId) : null;

  return (
    <div className="flex h-screen w-full bg-orbit-900 font-sans text-gray-100 overflow-hidden">
      {showCreateServer && <CreateServerModal lang={lang} onClose={() => setShowCreateServer(false)} onCreate={handleCreateServer} />}
      {showEditServer && <EditServerModal lang={lang} server={showEditServer} currentUser={auth.user!} onClose={() => setShowEditServer(null)} onSave={handleUpdateServer} onDelete={handleDeleteServer} onLeave={handleLeaveServer} />}
      {showInviteModal && <InviteModal lang={lang} server={showInviteModal} currentUser={auth.user!} onClose={() => setShowInviteModal(null)} onInvite={handleInviteUser} onInviteByUsername={handleInviteByUsername} />}
      {showCreateChannel && <CreateChannelModal lang={lang} type={showCreateChannel.type} onClose={() => setShowCreateChannel(null)} onCreate={handleCreateChannel} />}
      {showEditChannel && <EditChannelModal lang={lang} channel={showEditChannel} onClose={() => setShowEditChannel(null)} onSave={handleUpdateChannel} onDelete={handleDeleteChannel} />}
      {showSettings && auth.user && <SettingsModal lang={lang} user={auth.user} onClose={() => { setShowSettings(false); sounds.playClick(); }} onSave={handleUpdateUser} onLogout={handleLogout} />}
      {selectedProfile && <UserProfileModal lang={lang} user={selectedProfile} onClose={() => setSelectedProfile(null)} />}
      
      {unlockedAchievement && (
        <AchievementNotification 
          lang={lang} 
          achievement={unlockedAchievement} 
          onClose={() => setUnlockedAchievement(null)} 
        />
      )}

      <ServerList servers={servers} activeServerId={activeServerId} onSelectServer={selectServer} onCreateServer={() => { setShowCreateServer(true); sounds.playClick(); }} />

      <div className="w-60 bg-orbit-800 flex flex-col h-full border-r border-orbit-700">
        <div className="flex-1 overflow-hidden flex flex-col">
          {activeServerId === 'me' ? (
            <div className="flex flex-col h-full">
              <div className="h-12 border-b border-orbit-700 flex items-center px-4 font-bold text-white shadow-sm">{t.home}</div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                <div onClick={() => setActiveChannelId('friends')} className={`flex items-center px-2 py-2 rounded-lg cursor-pointer transition-colors ${activeChannelId === 'friends' || !activeChannelId ? 'bg-orbit-600 text-white shadow-lg' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}>
                  <span className="mr-3 text-orbit-accent relative"><Icons.Users /></span><span className="font-bold">{t.friends}</span>
                </div>
                <div onClick={() => setActiveChannelId('shop')} className={`flex items-center px-2 py-2 rounded-lg cursor-pointer transition-colors ${activeChannelId === 'shop' ? 'bg-orbit-600 text-white shadow-lg' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}>
                  <span className="mr-3 text-yellow-500">🛒</span><span className="font-bold">{lang === 'ru' ? 'Магазин Orbit' : 'Orbit Shop'}</span>
                </div>
                <div onClick={() => setActiveChannelId('news')} className={`flex items-center px-2 py-2 rounded-lg cursor-pointer transition-colors ${activeChannelId === 'news' ? 'bg-orbit-600 text-white shadow-lg' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}>
                  <span className="mr-3 text-orbit-accent"><Icons.MessageSquare /></span><span className="font-bold">{lang === 'ru' ? 'Новости' : 'News'}</span>
                </div>
                <div className="pt-4 px-2">
                  <h3 className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2">{t.directMessages}</h3>
                  <div className="space-y-[2px]">
                    {dmChannels.length > 0 ? dmChannels.map(dm => {
                      const other = dm.participants?.find(p => p.id !== auth.user?.id);
                      const otherFrame = other?.activeFrameId ? backend.getShopItemById(other.activeFrameId) : null;
                      
                      return (
                        <div key={dm.id} onClick={() => selectChannel(dm)} className={`flex items-center px-2 py-1.5 rounded cursor-pointer transition-colors group ${activeChannelId === dm.id ? 'bg-orbit-600 text-white shadow-inner' : 'text-gray-400 hover:bg-orbit-700/50 hover:text-gray-200'}`}>
                          <div className="relative mr-3 shrink-0" onClick={(e) => { e.stopPropagation(); if (other) setSelectedProfile(other); }}>
                            <div className={`w-8 h-8 rounded-full border border-white/5 overflow-hidden bg-orbit-900 ${otherFrame?.animationClass || ''}`} style={{ boxShadow: otherFrame?.value }}>
                              <img src={other?.avatarUrl} className="w-full h-full object-cover rounded-full" />
                            </div>
                            <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-orbit-800 ${other?.status === 'ONLINE' ? 'bg-green-500' : 'bg-gray-500'}`} />
                          </div>
                          <span className="font-medium truncate flex-1">{other?.username}</span>
                        </div>
                      );
                    }) : <div className="text-xs text-gray-600 italic px-1">{t.noDirectMessages}</div>}
                  </div>
                </div>
              </div>
            </div>
          ) : activeServer && <ChannelList lang={lang} server={activeServer} activeChannelId={activeChannelId} onSelectChannel={selectChannel} onAddChannel={(type) => { setShowCreateChannel({ type }); sounds.playClick(); }} onEditChannel={(ch) => { setShowEditChannel(ch); sounds.playClick(); }} onEditServer={() => { setShowEditServer(activeServer); sounds.playClick(); }} onInvitePeople={() => { setShowInviteModal(activeServer); sounds.playClick(); }} />}
        </div>

        {/* Voice Connection Status Bar */}
        {activeVoiceChannelId && activeChannelId !== activeVoiceChannelId && (
          <div className="bg-orbit-900/80 border-t border-orbit-700 p-2 flex items-center justify-between animate-in slide-in-from-bottom-2 duration-200">
            <div className="flex-1 min-w-0 mr-2 cursor-pointer group" onClick={() => setActiveChannelId(activeVoiceChannelId)}>
              <div className="text-[10px] font-black text-green-500 uppercase flex items-center">
                <span className="w-1.5 h-1.5 bg-green-500 rounded-full mr-1.5 animate-pulse"></span>
                {lang === 'ru' ? 'В ГОЛОСЕ' : 'VOICE CONNECTED'}
              </div>
              <div className="text-xs font-bold text-gray-400 truncate group-hover:text-white transition-colors">{voiceChannel?.name}</div>
            </div>
            <div className="flex space-x-1">
              <button onClick={() => setIsMutedManually(!isMutedManually)} className={`p-1.5 rounded-lg transition-all ${isMutedManually ? 'bg-red-500 text-white' : 'bg-orbit-700 text-gray-400 hover:text-white'}`}><Icons.MicOff /></button>
              <button onClick={handleLeaveVoice} className="p-1.5 rounded-lg bg-red-600/20 text-red-500 hover:bg-red-600 hover:text-white transition-all"><Icons.X /></button>
            </div>
          </div>
        )}

        {/* Bottom User Bar */}
        <div className="bg-orbit-900/50 p-2 flex items-center space-x-2 border-t border-orbit-700 min-h-[52px]">
          <div className="relative group cursor-pointer shrink-0" onClick={() => setSelectedProfile(auth.user)}>
            <div className={`w-8 h-8 rounded-full border border-white/5 overflow-hidden bg-orbit-900 ${userFrame?.animationClass || ''}`} style={{ boxShadow: userFrame?.value }}>
              <img src={auth.user?.avatarUrl} className="w-full h-full object-cover" />
            </div>
            <div className={`absolute bottom-0 right-0 w-3 h-3 border-2 border-orbit-800 rounded-full ${isMutedManually ? 'bg-red-500' : 'bg-green-500'}`} />
          </div>
          
          <div className="flex-1 min-w-0 flex flex-col justify-center">
            <div className="text-sm font-bold text-white truncate leading-tight">
              {auth.user?.settings?.nickname || auth.user?.username}
            </div>
            <div className="text-[10px] text-yellow-500 font-black flex items-center gap-1.5 mt-0.5">
              <Icons.Coin className="w-3 h-3 shrink-0" />
              <span>{auth.user?.coins.toLocaleString()}</span>
            </div>
          </div>

          <div className="flex items-center shrink-0 space-x-0.5">
            <button 
              onClick={() => setIsMutedManually(!isMutedManually)} 
              className={`p-1.5 rounded-lg transition-all ${isMutedManually ? 'text-red-500 bg-red-500/10' : 'text-gray-400 hover:text-white hover:bg-orbit-700'}`}
              title={t.toggleMute}
            >
              <Icons.MicOff />
            </button>
            <button 
              onClick={() => setShowSettings(true)} 
              className="p-1.5 hover:bg-orbit-700 rounded-lg text-gray-400 hover:text-white transition-all"
              title={t.settingsTooltip}
            >
              <Icons.Settings />
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 flex min-w-0 bg-orbit-700/20 relative">
        <div className="flex-1 flex flex-col min-w-0">
          {activeServerId === 'me' && activeChannelId === 'shop' ? (
            <ShopView lang={lang} currentUser={auth.user!} onRefresh={refreshUserData} />
          ) : activeServerId === 'me' && activeChannelId === 'news' ? (
            <NewsView lang={lang} currentUser={auth.user!} />
          ) : activeServerId === 'me' && (!activeChannelId || activeChannelId === 'friends') ? (
            <FriendsView lang={lang} currentUser={auth.user!} onAddFriend={handleAddFriend} onSelectDM={selectChannel} refreshUser={refreshUserData} onOpenProfile={setSelectedProfile} />
          ) : !activeChannel ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-500">
              <p className="font-bold">{t.selectChannelPrompt}</p>
            </div>
          ) : activeChannel.type === ChannelType.TEXT || activeChannel.type === ChannelType.DM ? (
            <ErrorBoundary>
              <ChatArea
                lang={lang}
                channel={activeChannel}
                currentUser={auth.user!}
                onOpenProfile={setSelectedProfile}
                onNavigateToChannel={openChannelById}
                pendingJumpMessageId={pendingJump?.channelId === activeChannel.id ? pendingJump.messageId : null}
                onClearPendingJump={() => setPendingJump(null)}
                onRequestJump={(channelId, messageId) => {
                  openChannelById(channelId);
                  setPendingJump({ channelId, messageId });
                }}
              />
            </ErrorBoundary>
          ) : (
            <div className="flex-1" />
          )}
        </div>
        
        {activeServerId !== 'me' && (
          <MemberSidebar 
            lang={lang} 
            members={serverMembers} 
            onOpenProfile={setSelectedProfile} 
          />
        )}
        {activeVoiceChannelId && voiceChannel && (
          <div className={`absolute ${activeChannelId === activeVoiceChannelId ? 'inset-0' : 'bottom-4 right-4'} z-40`}>
            <VoiceStage
              lang={lang}
              channel={voiceChannel}
              currentUser={auth.user!}
              onLeave={handleLeaveVoice}
              isMuted={isMutedManually}
              onToggleMute={() => setIsMutedManually(!isMutedManually)}
              collapsed={activeChannelId !== activeVoiceChannelId}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
