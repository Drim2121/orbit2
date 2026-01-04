
import React, { useState, useEffect, useRef } from 'react';
import { User, ShopCollection, ShopItem, ShopStateItem } from '../types';
import { backend, ShopOffer, OfferHistoryEntry } from '../services/backend';
import { Icons } from './Icons';
import { translations } from '../translations';
import { sounds } from '../services/soundService';
import { CreateBannerModal, processFile, CategoryManagerModal } from './Modals';

interface ShopViewProps {
  lang: 'en' | 'ru';
  currentUser: User;
  onRefresh: () => void;
}

const ItemOfferTimer: React.FC<{ endsAt: number; t: any }> = ({ endsAt, t }) => {
  const [timeLeft, setTimeLeft] = useState<string>('');

  useEffect(() => {
    const update = () => {
      const diff = endsAt - Date.now();
      if (diff <= 0) {
        setTimeLeft('');
        return;
      }
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      const hours = Math.floor(mins / 60);
      if (hours > 0) {
        setTimeLeft(`${hours}h ${mins % 60}m`);
      } else {
        setTimeLeft(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
      }
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  if (!timeLeft) return null;

  return (
    <span className="ml-1 font-mono">{timeLeft}</span>
  );
};

export const ShopView: React.FC<ShopViewProps> = ({ lang, currentUser, onRefresh }) => {
  const t = translations[lang];
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'FRAME' | 'BANNER' | 'ARCHIVE'>('ALL');
  const [dailyCountdown, setDailyCountdown] = useState<string>('');
  const [currentOffers, setCurrentOffers] = useState<ShopOffer[]>([]);
  const [allShopItems, setAllShopItems] = useState<ShopItem[]>([]);
  const [collections, setCollections] = useState<ShopCollection[]>([]);
  const [showCreator, setShowCreator] = useState(false);
  const [showCatManager, setShowCatManager] = useState(false);
  
  const lastClaim = currentUser.lastDailyClaim ? new Date(currentUser.lastDailyClaim).getTime() : 0;
  const nextClaim = lastClaim + 24 * 60 * 60 * 1000;
  const now = Date.now();
  const canClaim = now >= nextClaim;

  const isDev = currentUser.isDeveloper;

  const calculateRemainingTime = (targetTime: number) => {
    const diff = targetTime - Date.now();
    if (diff <= 0) return null;
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  const mapStateItemToShopItem = (item: ShopStateItem): ShopItem => ({
    id: item.id,
    name: item.title,
    price: item.price,
    type: item.type === 'banner' ? 'BANNER' : 'FRAME',
    value: item.imageUrl,
    rarity: item.rarity || 'RARE',
    isAnimated: item.isAnimated,
    animationClass: item.animationClass,
    zoom: item.zoom,
    positionX: item.positionX,
    positionY: item.positionY,
    categoryId: item.collectionId || undefined,
    isArchived: item.archived,
    custom: item.custom,
    createdAt: item.createdAt,
    ownerId: item.ownerId,
    order: item.order
  });

  const loadData = async () => {
    try {
      const state = await backend.getShopState();
      setCollections(Array.isArray(state.collections) ? state.collections.slice().sort((a, b) => a.order - b.order) : []);
      const items = Array.isArray(state.items) ? state.items.map(mapStateItemToShopItem) : [];
      setAllShopItems(items);
      const initial = backend.getShopOffers();
      setCurrentOffers(initial.offers);
    } catch (err) {
      console.error('[ShopView] loadData failed:', err);
      alert(lang === 'ru' ? 'Ошибка загрузки магазина.' : 'Failed to load shop data.');
    }
  };

  useEffect(() => {
    void loadData();
    const unsubShop = backend.subscribe('shopUpdated', () => { void loadData(); });
    const unsubOffers = backend.subscribe('shopOffersUpdated', (data: any) => setCurrentOffers(data.offers));

    if (!canClaim) {
        setDailyCountdown(calculateRemainingTime(nextClaim) || '');
    }

    const timer = setInterval(() => {
      const remaining = calculateRemainingTime(nextClaim);
      setDailyCountdown(remaining || '');
    }, 1000);

    return () => {
      unsubShop();
      unsubOffers();
      clearInterval(timer);
    };
  }, [currentUser.id, currentUser.lastDailyClaim]);

  const handleClaimDaily = async () => {
    if (!canClaim) return;
    try {
      await backend.claimDailyCoins(currentUser.id);
      sounds.playJoin();
      onRefresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error");
    }
  };

  const handleBuy = async (item: ShopItem) => {
    try {
      await backend.buyItem(currentUser.id, item.id);
      sounds.playMessageReceived();
      onRefresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error");
    }
  };

  const handleEquip = async (item: ShopItem) => {
    const isEquipped = item.type === 'FRAME' 
      ? currentUser.activeFrameId === item.id 
      : currentUser.activeBannerId === item.id;
    await backend.equipItem(currentUser.id, isEquipped ? undefined : item.id, item.type);
    sounds.playClick();
    onRefresh();
  };

  const handleCreateBanner = async (item: Omit<ShopItem, 'id'>) => {
    try {
      await backend.createShopItem({
        type: 'banner',
        title: item.name,
        imageUrl: item.value,
        price: item.price,
        collectionId: item.categoryId || null,
        ownerId: currentUser.id,
        custom: true,
        rarity: item.rarity,
        isAnimated: item.isAnimated,
        animationClass: item.animationClass,
        zoom: item.zoom,
        positionX: item.positionX,
        positionY: item.positionY
      });
      sounds.playJoin();
      onRefresh();
    } catch (err) {
      console.error('[ShopView] create banner failed:', err);
      alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка создания баннера.' : 'Failed to create banner.'));
    }
  };

  const handleToggleArchive = async (e: React.MouseEvent, id: string, nextArchived: boolean) => {
    e.stopPropagation();
    try {
      await backend.updateShopItem(id, { archived: nextArchived });
      sounds.playClick();
      await loadData();
    } catch (err) {
      console.error('[ShopView] toggle archive failed:', err);
      alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка архивации.' : 'Failed to archive item.'));
    }
  };

  const handleSetCategory = async (itemId: string, catId: string) => {
    try {
      await backend.updateShopItem(itemId, { collectionId: catId || null });
      sounds.playClick();
      await loadData();
    } catch (err) {
      console.error('[ShopView] set category failed:', err);
      alert(err instanceof Error ? err.message : (lang === 'ru' ? 'Ошибка обновления коллекции.' : 'Failed to move item.'));
    }
  };
  
  const visibleItems = allShopItems.filter(i => {
    const collection = collections.find(c => c.id === i.categoryId);
    const isCollectionArchived = collection && collection.archived;
    if (activeFilter === 'ARCHIVE') return i.isArchived || isCollectionArchived;
    if (!isDev && (i.isArchived || isCollectionArchived)) return false;
    return activeFilter === 'ALL' || i.type === activeFilter;
  });

  const visibleCollections = collections.filter(c => {
    if (activeFilter === 'ARCHIVE') return c.archived || allShopItems.some(i => i.categoryId === c.id && i.isArchived);
    return isDev || !c.archived;
  });

  const renderItem = (item: ShopItem) => {
    const isOwned = currentUser.inventory?.includes(item.id);
    const isEquipped = item.type === 'FRAME' 
      ? currentUser.activeFrameId === item.id 
      : currentUser.activeBannerId === item.id;
    
    const offer = currentOffers.find(o => o.itemId === item.id);
    const finalPrice = offer ? Math.floor(item.price * offer.multiplier) : item.price;
    
    const bannerStyle = item.type === 'BANNER' ? {
      backgroundImage: `url(${item.value})`,
      backgroundSize: item.zoom ? `${item.zoom}%` : 'cover',
      backgroundPosition: `${item.positionX ?? 50}% ${item.positionY ?? 50}%`,
      backgroundRepeat: 'no-repeat'
    } : {};

    const parentCat = collections.find(c => c.id === item.categoryId);
    const isEffectiveArchived = item.isArchived || (parentCat && parentCat.archived);

    return (
      <div key={item.id} className={`glass-panel rounded-2xl flex flex-col group hover:border-orbit-accent/40 transition-all hover:scale-[1.02] relative ${isEffectiveArchived ? 'opacity-75 grayscale' : ''}`}>
        
        {isDev && (
          <div className="absolute top-2 left-2 z-40 flex flex-col space-y-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={(e) => handleToggleArchive(e, item.id, !item.isArchived)} className="p-1.5 rounded-lg bg-black/70 text-white hover:bg-orbit-accent backdrop-blur transition-all border border-white/10" title={item.isArchived ? (lang === 'ru' ? 'Восстановить' : 'Restore') : (lang === 'ru' ? 'В архив' : 'Archive')}>
              {item.isArchived ? <Icons.Plus /> : <Icons.X />}
            </button>
            <div className="relative group/cat">
              <button className="p-1.5 rounded-lg bg-black/70 text-white hover:bg-orbit-accent backdrop-blur transition-all border border-white/10"><Icons.Briefcase /></button>
              <div className="absolute left-full top-0 pl-2 hidden group-hover/cat:block z-50 w-48">
                  <div className="bg-orbit-900/95 backdrop-blur-md border border-orbit-700 rounded-xl shadow-2xl p-1.5 animate-in slide-in-from-left-2 duration-150">
                      <div className="text-[8px] font-black text-gray-500 uppercase mb-1 px-2 pt-1">{lang === 'ru' ? 'Переместить в...' : 'Move to...'}</div>
                      <button onClick={() => handleSetCategory(item.id, '')} className={`w-full text-left px-3 py-2 text-[10px] rounded-lg hover:bg-white/10 transition-colors ${!item.categoryId ? 'text-orbit-accent font-bold bg-white/5' : 'text-gray-300'}`}>{lang === 'ru' ? 'Общее' : 'General'}</button>
                      <div className="h-px bg-white/10 my-1 mx-1" />
                      {collections.filter(c => !c.archived).map(cat => (
                          <button key={cat.id} onClick={() => handleSetCategory(item.id, cat.id)} className={`w-full text-left px-3 py-2 text-[10px] rounded-lg hover:bg-white/10 transition-colors mb-0.5 ${item.categoryId === cat.id ? 'text-orbit-accent font-bold bg-white/5' : 'text-gray-300'}`} style={{ color: item.categoryId === cat.id ? cat.color : undefined }}>
                              <span className="w-2 h-2 rounded-full inline-block mr-2" style={{ backgroundColor: cat.color }}></span>{cat.name}
                          </button>
                      ))}
                  </div>
              </div>
            </div>
          </div>
        )}

        <div className="h-32 relative bg-orbit-900 flex items-center justify-center overflow-hidden rounded-t-2xl group-hover:brightness-110 transition-all">
          {item.type === 'BANNER' ? (
            <div className={`w-full h-full ${item.animationClass || ''}`} style={bannerStyle} />
          ) : (
            <div className={`w-16 h-16 rounded-full bg-orbit-800 relative flex items-center justify-center ${item.animationClass || ''}`} style={{ boxShadow: item.value }}>
              <img src={currentUser.avatarUrl} className="w-full h-full rounded-full object-cover border-2 border-orbit-900" alt="" />
            </div>
          )}
          <div className={`absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-black uppercase ${
            item.rarity === 'LEGENDARY' ? 'bg-yellow-500 text-black shadow-[0_0_10px_rgba(234,179,8,0.5)]' : 
            item.rarity === 'EPIC' ? 'bg-purple-600 text-white shadow-[0_0_10px_rgba(147,51,234,0.5)]' :
            item.rarity === 'RARE' ? 'bg-blue-500 text-white shadow-[0_0_10px_rgba(59,130,246,0.5)]' : 'bg-gray-600 text-white'
          }`}>{item.rarity}</div>
          {offer && (
            <div className={`absolute bottom-2 left-2 right-2 px-2 py-1.5 rounded-lg flex items-center justify-between shadow-lg backdrop-blur-md border border-white/10 animate-pulse ${offer.multiplier < 1 ? 'bg-green-600/90' : 'bg-red-600/90'}`}>
                <div className="flex flex-col leading-none">
                    <span className="text-[10px] font-black text-white uppercase tracking-tighter">{offer.multiplier < 1 ? t.sale : t.priceUp}</span>
                    <span className="text-[12px] font-black text-white">{offer.multiplier < 1 ? `-${Math.round((1 - offer.multiplier) * 100)}%` : `+${Math.round((offer.multiplier - 1) * 100)}%`}</span>
                </div>
                <div className="text-[9px] font-mono font-bold text-white bg-black/20 px-1.5 py-0.5 rounded"><ItemOfferTimer endsAt={offer.endsAt} t={t} /></div>
            </div>
          )}
        </div>
        
        <div className="p-4 flex flex-col flex-1 bg-orbit-800/30 rounded-b-2xl">
          <div className="flex justify-between items-start mb-1">
             <h4 className="font-bold text-white truncate max-w-[80%]">{item.name}</h4>
             {item.isAnimated && <span className="text-[7px] bg-orbit-accent px-1 rounded text-white font-black tracking-tighter">ANIM</span>}
          </div>
          <p className="text-[10px] text-gray-500 uppercase font-black tracking-widest mb-4">{item.type}</p>
          <div className="mt-auto">
            {isOwned ? (
              <button onClick={() => handleEquip(item)} className={`w-full py-2 rounded-xl text-[10px] font-black tracking-widest transition-all ${isEquipped ? 'bg-white text-black' : 'bg-orbit-accent text-white hover:bg-orbit-accentHover'}`}>
                {isEquipped ? (lang === 'ru' ? 'СНЯТЬ' : 'UNEQUIP') : (lang === 'ru' ? 'НАДЕТЬ' : 'EQUIP')}
              </button>
            ) : (
              <button onClick={() => handleBuy(item)} disabled={currentUser.coins < finalPrice} className={`w-full py-2 rounded-xl text-[10px] font-black tracking-widest transition-all flex items-center justify-center flex-col relative overflow-hidden group/btn ${currentUser.coins >= finalPrice ? 'bg-orbit-600 text-white hover:bg-orbit-accent' : 'bg-orbit-900 text-gray-600 cursor-not-allowed border border-white/5'}`}>
                {offer ? (
                    <div className="flex items-center space-x-2">
                        <span className="line-through text-gray-400 opacity-70 text-[9px] flex items-center gap-1"><Icons.Coin className="w-2 h-2 grayscale" /> {item.price.toLocaleString()}</span>
                        <span className={`text-[12px] flex items-center gap-1 ${offer.multiplier < 1 ? 'text-green-300' : 'text-red-300'}`}><Icons.Coin className="w-2.5 h-2.5" /> {finalPrice.toLocaleString()}</span>
                    </div>
                ) : (
                    <span className="flex items-center gap-1.5"><Icons.Coin className="w-3 h-3" /> {finalPrice.toLocaleString()}</span>
                )}
                <span className="opacity-70 group-hover/btn:opacity-100 transition-opacity text-[8px] mt-0.5">{lang === 'ru' ? 'КУПИТЬ' : 'BUY'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-orbit-700/30 overflow-hidden h-full">
      {showCreator && <CreateBannerModal lang={lang} collections={collections} onClose={() => setShowCreator(false)} onCreate={handleCreateBanner} />}
      {showCatManager && <CategoryManagerModal lang={lang} onClose={() => setShowCatManager(false)} onRefresh={loadData} />}
      
      <div className="h-12 border-b border-orbit-700 flex items-center px-4 bg-orbit-800 shrink-0 justify-between">
        <div className="flex items-center space-x-6">
          <div className="flex items-center text-orbit-accent font-bold"><span className="mr-2 text-xl">🛒</span>Shop</div>
          <div className="flex space-x-1">
            {(['ALL', 'FRAME', 'BANNER', 'ARCHIVE'] as const).map(f => (
              (f !== 'ARCHIVE' || isDev) && (
                <button key={f} onClick={() => setActiveFilter(f)} className={`px-3 py-1 rounded text-[10px] font-black transition-all ${activeFilter === f ? 'bg-orbit-accent text-white' : 'text-gray-400 hover:bg-orbit-700'}`}>{f}</button>
              )
            ))}
          </div>
          
          {isDev && (
            <div className="flex space-x-1 border-l border-orbit-700 pl-4">
                <button onClick={() => setShowCreator(true)} className="p-1.5 rounded-lg bg-orbit-700 text-green-500 hover:text-white transition-colors" title={lang === 'ru' ? 'Создать предмет' : 'Create Item'}><Icons.Plus /></button>
                <button onClick={() => setShowCatManager(true)} className="p-1.5 rounded-lg bg-orbit-700 text-orbit-accent hover:text-white transition-colors" title={lang === 'ru' ? 'Управление коллекциями' : 'Manage Collections'}><Icons.Briefcase /></button>
            </div>
          )}
        </div>
        <div className="flex items-center space-x-4">
          <div className="bg-orbit-900 px-3 py-1.5 rounded-full border border-yellow-500/30 text-yellow-500 text-sm font-black shadow-lg flex items-center gap-2"><Icons.Coin className="w-4 h-4" /> {currentUser.coins.toLocaleString()}</div>
          <button onClick={handleClaimDaily} disabled={!canClaim} className={`px-4 py-1.5 rounded-full text-[10px] font-black transition-all ${canClaim ? 'bg-green-600 text-white shadow-lg shadow-green-600/20' : 'bg-orbit-900 text-gray-500'}`}>
            {canClaim ? (lang === 'ru' ? 'ЗАБРАТЬ 500 OC' : 'CLAIM 500 OC') : `⏳ ${dailyCountdown}`}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-12 custom-scrollbar">
        {visibleCollections.map(cat => {
            const items = visibleItems.filter(i => i.categoryId === cat.id);
            if (items.length === 0 && activeFilter !== 'ALL' && activeFilter !== 'ARCHIVE') return null;
            return (
                <div key={cat.id} className="space-y-6 animate-in fade-in duration-500">
                    <h3 className="text-xl font-black italic uppercase flex items-center" style={{ color: cat.color }}>{cat.name} {cat.archived && <span className="ml-3 text-[10px] bg-orbit-700 text-gray-400 px-2 py-0.5 rounded">ARCHIVED</span>}</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">{items.length > 0 ? items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(renderItem) : <div className="text-gray-600 text-xs italic">No items here.</div>}</div>
                </div>
            );
        })}
        <div className="space-y-6">
            <h3 className="text-xl font-black text-gray-400 italic uppercase">{lang === 'ru' ? 'Общее' : 'General'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">{visibleItems.filter(i => !i.categoryId || !collections.find(c => c.id === i.categoryId)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(renderItem)}</div>
        </div>
      </div>
    </div>
  );
};
