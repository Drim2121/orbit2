import React, { useEffect, useRef, useState } from 'react';

type LazyImageProps = {
  src: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  imgClassName?: string;
  onClick?: () => void;
  onLoad?: (img?: HTMLImageElement) => void;
  onError?: () => void;
};

export const LazyImage: React.FC<LazyImageProps> = ({ src, alt, className, style, imgClassName, onClick, onLoad, onError }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
          }
        });
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className={className} style={style}>
      {!isLoaded && (
        <div className={`${imgClassName || ''} bg-orbit-800/60 animate-pulse rounded-lg`} />
      )}
      {isVisible && (
        <img
          src={src}
          alt={alt || ''}
          loading="lazy"
          onLoad={(event) => {
            setIsLoaded(true);
            onLoad?.(event.currentTarget);
          }}
          onError={() => {
            setIsLoaded(true);
            onError?.();
          }}
          onClick={onClick}
          className={`${imgClassName || ''} ${isLoaded ? 'opacity-100' : 'opacity-0'} transition-opacity`}
        />
      )}
    </div>
  );
};
