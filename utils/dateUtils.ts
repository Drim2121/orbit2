
import { translations } from '../translations';

export const formatLastSeen = (isoString: string, lang: 'en' | 'ru') => {
  const t = translations[lang];
  const date = new Date(isoString);
  const now = new Date();
  
  // Ensure we don't show future times due to slight clock drifts
  const diffInMs = Math.max(0, now.getTime() - date.getTime());
  const diffInSeconds = Math.floor(diffInMs / 1000);
  const diffInMins = Math.floor(diffInSeconds / 60);
  const diffInHours = Math.floor(diffInMins / 60);

  if (diffInSeconds < 60) return t.justNow;
  if (diffInMins < 60) return `${diffInMins}${t.minAgo}`;
  if (diffInHours < 24) return `${diffInHours}${t.hourAgo}`;
  
  // Check specifically for yesterday (calendar day)
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.getDate() === yesterday.getDate() && 
      date.getMonth() === yesterday.getMonth() && 
      date.getFullYear() === yesterday.getFullYear()) {
      return t.yesterday;
  }

  return date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: now.getFullYear() !== date.getFullYear() ? 'numeric' : undefined
  });
};

export const isNewDay = (prevDateStr: string, currDateStr: string) => {
  const prevDate = new Date(prevDateStr);
  const currDate = new Date(currDateStr);
  return (
    prevDate.getDate() !== currDate.getDate() ||
    prevDate.getMonth() !== currDate.getMonth() ||
    prevDate.getFullYear() !== currDate.getFullYear()
  );
};

export const formatFullDate = (isoString: string, lang: 'en' | 'ru') => {
  return new Date(isoString).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};
