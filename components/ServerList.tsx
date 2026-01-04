import React from 'react';
import { Server } from '../types';
import { Icons } from './Icons';

interface ServerListProps {
  servers: Server[];
  activeServerId: string | null;
  onSelectServer: (id: string) => void;
  onCreateServer: () => void;
}

export const ServerList: React.FC<ServerListProps> = ({ servers, activeServerId, onSelectServer, onCreateServer }) => {
  return (
    <div className="w-[72px] h-full bg-orbit-800 flex flex-col items-center py-3 space-y-2 border-r border-orbit-700">
      {/* Home / DM Icon */}
      <div 
        className="w-12 h-12 bg-orbit-600 rounded-[24px] hover:rounded-[16px] hover:bg-orbit-accent transition-all duration-200 cursor-pointer flex items-center justify-center text-white mb-2"
        onClick={() => onSelectServer('me')}
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
      </div>

      <div className="w-8 h-[2px] bg-orbit-700 rounded-full mx-auto" />

      {servers.map((server) => {
        const isActive = activeServerId === server.id;
        return (
          <div key={server.id} className="relative group w-full flex justify-center">
            {/* Active Indicator */}
            <div className={`absolute left-0 top-1/2 -translate-y-1/2 w-[4px] bg-white rounded-r-lg transition-all duration-200 ${isActive ? 'h-8' : 'h-2 opacity-0 group-hover:opacity-100'}`} />
            
            <button
              onClick={() => onSelectServer(server.id)}
              className={`w-12 h-12 rounded-[24px] hover:rounded-[16px] transition-all duration-200 overflow-hidden ${isActive ? 'rounded-[16px] ring-2 ring-orbit-accent' : ''}`}
            >
              {server.iconUrl ? (
                <img src={server.iconUrl} alt={server.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-orbit-600 flex items-center justify-center text-sm font-bold">
                  {server.name.substring(0, 2).toUpperCase()}
                </div>
              )}
            </button>
            
            {/* Tooltip */}
            <div className="absolute left-[76px] top-1/2 -translate-y-1/2 bg-black px-3 py-2 rounded text-xs font-bold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 shadow-xl">
              {server.name}
            </div>
          </div>
        );
      })}

      <div className="flex-1" />
      <div className="flex flex-col items-center gap-2 pb-2">
        <div 
          onClick={onCreateServer}
          className="w-12 h-12 bg-orbit-700 rounded-[24px] hover:rounded-[16px] hover:bg-green-600 text-green-500 hover:text-white transition-all duration-200 cursor-pointer flex items-center justify-center group"
        >
          <Icons.Plus />
        </div>
        <div className="text-[10px] text-gray-500 font-bold text-center leading-tight">
          Orbit • 1.0 Beta
        </div>
      </div>
    </div>
  );
};
