
import React, { useState, useEffect } from 'react';
import { User, Friend, UserStatus, Channel, ServerInvitation } from '../types';
import { Icons } from './Icons';
import { translations } from '../translations';
import { backend } from '../services/backend';
import { sounds } from '../services/soundService';
import { formatLastSeen } from '../utils/dateUtils';

interface FriendsViewProps {
  lang: 'en' | 'ru';
  currentUser: User;
  onAddFriend: (username: string) => void;
  onSelectDM: (channel: Channel) => void;
  refreshUser: () => void;
  onOpenProfile: (user: User) => void;
}

export const FriendsView: React.FC<FriendsViewProps> = ({ lang, currentUser, onAddFriend, onSelectDM, refreshUser, onOpenProfile }) => {
  const [activeTab, setActiveTab] = useState<'online' | 'all' | 'pending' | 'add'>('online');
  const [friendName, setFriendName] = useState('');
  const t = translations[lang];

  const friends = currentUser.friends || [];
  const onlineFriends = friends.filter(f => f.user.status === UserStatus.ONLINE && f.status === 'ACCEPTED');
  const pendingIncoming = friends.filter(f => f.status === 'PENDING');
  const pendingOutgoing = friends.filter(f => f.status === 'OUTGOING_PENDING');
  const acceptedFriends = friends.filter(f => f.status === 'ACCEPTED');
  const serverInvites = currentUser.pendingServerInvitations || [];

  const handleFriendAction = async (friendId: string, accept: boolean) => {
    sounds.playClick();
    await backend.handleFriendRequest(currentUser.id, friendId, accept);
    refreshUser();
  };

  const handleRemoveFriend = async (targetId: string) => {
    if (window.confirm(t.unfriendConfirm)) {
      sounds.playClick();
      await backend.removeFriend(currentUser.id, targetId);
      refreshUser();
    }
  };

  const handleInviteAction = async (inviteId: string, accept: boolean) => {
    sounds.playClick();
    await backend.handleServerInvitation(currentUser.id, inviteId, accept);
    refreshUser();
  };

  const startDM = async (targetId: string) => {
    sounds.playClick();
    const channel = await backend.getOrCreateDMChannel(currentUser.id, targetId);
    onSelectDM(channel);
  };

  const renderTabContent = () => {
    if (activeTab === 'add') {
      return (
        <div className="p-6">
          <h2 className="text-xl font-bold text-white mb-2">{t.addFriendTitle}</h2>
          <p className="text-gray-400 text-sm mb-4">{t.addFriendDesc}</p>
          <form onSubmit={(e) => { e.preventDefault(); onAddFriend(friendName); setFriendName(''); }} className="relative">
            <input
              type="text"
              className="w-full bg-orbit-900 border border-orbit-700 text-white rounded-lg p-3 outline-none focus:border-orbit-accent pr-32 transition-colors"
              placeholder={t.addFriendPlaceholder}
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
            />
            <button className="absolute right-2 top-2 bottom-2 bg-orbit-accent hover:bg-orbit-accentHover px-4 rounded text-sm font-bold transition-colors">
              {t.sendRequest}
            </button>
          </form>
        </div>
      );
    }

    if (activeTab === 'pending') {
      return (
        <div className="p-4 space-y-6">
          {serverInvites.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-gray-500 uppercase px-2 mb-2">{t.serverInvites} — {serverInvites.length}</h3>
              {serverInvites.map(invite => (
                <div key={invite.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-orbit-700/50 group transition-colors">
                  <div className="flex flex-col">
                    <span className="text-white font-bold text-sm">{invite.serverName}</span>
                    <span className="text-xs text-gray-400">{invite.inviterName} invited you</span>
                  </div>
                  <div className="flex space-x-2">
                    <button onClick={() => handleInviteAction(invite.id, true)} className="p-2 bg-orbit-900 rounded-lg text-green-500 hover:bg-green-500 hover:text-white transition-all"><Icons.Plus /></button>
                    <button onClick={() => handleInviteAction(invite.id, false)} className="p-2 bg-orbit-900 rounded-lg text-red-500 hover:bg-red-500 hover:text-white transition-all"><Icons.X /></button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div>
            <h3 className="text-xs font-bold text-gray-500 uppercase px-2 mb-2">{t.friendRequests} — {pendingIncoming.length + pendingOutgoing.length}</h3>
            <div className="space-y-2">
              {pendingIncoming.map(f => (
                <div key={f.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-orbit-700/50 group transition-colors">
                  <div className="flex items-center space-x-3">
                    <img 
                      src={f.user.avatarUrl} 
                      className="w-10 h-10 rounded-full object-cover cursor-pointer" 
                      onClick={() => onOpenProfile(f.user)}
                    />
                    <div>
                      <div className="font-bold text-white text-sm">{f.user.username} <span className="text-gray-500 text-xs font-normal">#{f.user.discriminator}</span></div>
                      <div className="text-xs text-orbit-accent">{t.incomingRequests}</div>
                    </div>
                  </div>
                  <div className="flex space-x-2">
                    <button onClick={() => handleFriendAction(f.id, true)} className="p-2 bg-orbit-900 rounded-lg text-green-500 hover:bg-green-500 hover:text-white transition-all"><Icons.Plus /></button>
                    <button onClick={() => handleFriendAction(f.id, false)} className="p-2 bg-orbit-900 rounded-lg text-red-500 hover:bg-red-500 hover:text-white transition-all"><Icons.X /></button>
                  </div>
                </div>
              ))}
              {pendingOutgoing.map(f => (
                <div key={f.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-orbit-700/50 group transition-colors opacity-70">
                  <div className="flex items-center space-x-3">
                    <img 
                      src={f.user.avatarUrl} 
                      className="w-10 h-10 rounded-full object-cover cursor-pointer" 
                      onClick={() => onOpenProfile(f.user)}
                    />
                    <div>
                      <div className="font-bold text-white text-sm">{f.user.username} <span className="text-gray-500 text-xs font-normal">#{f.user.discriminator}</span></div>
                      <div className="text-xs text-gray-400">{t.outgoingRequests}</div>
                    </div>
                  </div>
                  <button onClick={() => handleFriendAction(f.id, false)} className="p-2 bg-orbit-900 rounded-lg text-gray-400 hover:text-red-500 transition-all"><Icons.X /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    const list = activeTab === 'online' ? onlineFriends : acceptedFriends;

    if (list.length === 0) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-500">
          <div className="w-48 h-48 bg-orbit-800 rounded-full flex items-center justify-center mb-4 opacity-20">
            <Icons.Users />
          </div>
          <p>{t.noFriends}</p>
        </div>
      );
    }

    return (
      <div className="p-4 space-y-2">
        <h3 className="text-xs font-bold text-gray-500 uppercase px-2 mb-2">
          {t[activeTab]} — {list.length}
        </h3>
        {list.map(f => (
          <div key={f.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-orbit-700/50 group transition-colors cursor-pointer">
            <div className="flex items-center space-x-3" onClick={() => startDM(f.user.id)}>
              <div className="relative cursor-pointer" onClick={(e) => { e.stopPropagation(); onOpenProfile(f.user); }}>
                <img src={f.user.avatarUrl} className="w-10 h-10 rounded-full object-cover" />
                <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-orbit-800 ${f.user.status === 'ONLINE' ? 'bg-green-500' : 'bg-gray-500'}`}></div>
              </div>
              <div>
                <div className="font-bold text-white text-sm">{f.user.username} <span className="text-gray-500 text-xs font-normal">#{f.user.discriminator}</span></div>
                <div className="text-xs text-gray-400">
                  {f.user.status === 'ONLINE' ? t.online : `${t.lastSeen} ${formatLastSeen(f.user.lastActiveAt, lang)}`}
                </div>
              </div>
            </div>
            <div className="flex space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
              <button onClick={() => startDM(f.user.id)} className="p-2 bg-orbit-900 rounded-full text-gray-400 hover:text-white" title={t.messagePlaceholder}><Icons.MessageSquare /></button>
              <button onClick={() => handleRemoveFriend(f.user.id)} className="p-2 bg-orbit-900 rounded-full text-gray-400 hover:text-red-500" title={t.removeFriend}><Icons.X /></button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-orbit-700/30">
      <div className="h-12 border-b border-orbit-700 flex items-center px-4 space-x-4 bg-orbit-800 shadow-sm">
        <div className="flex items-center text-gray-300 font-bold border-r border-orbit-700 pr-4 mr-2">
          <span className="mr-2"><Icons.Users /></span>
          {t.friends}
        </div>
        <div className="flex space-x-1">
          {['online', 'all', 'pending'].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab as any)}
              className={`px-3 py-1 rounded text-sm font-medium transition-colors relative ${activeTab === tab ? 'bg-orbit-600 text-white' : 'text-gray-400 hover:bg-orbit-700 hover:text-gray-200'}`}
            >
              {t[tab as 'online' | 'all' | 'pending']}
              {tab === 'pending' && (serverInvites.length + pendingIncoming.length) > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center animate-pulse">
                  {(serverInvites.length + pendingIncoming.length)}
                </span>
              )}
            </button>
          ))}
          <button
            onClick={() => setActiveTab('add')}
            className={`px-3 py-1 rounded text-sm font-bold ml-2 transition-colors ${activeTab === 'add' ? 'text-green-500' : 'bg-green-600 text-white hover:bg-green-700'}`}
          >
            {t.addFriend}
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {renderTabContent()}
      </div>
    </div>
  );
};
