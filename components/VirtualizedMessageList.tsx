import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { VariableSizeList } from 'react-window';
import AutoSizer from 'react-virtualized-auto-sizer';

type VirtualizedMessageListProps<T> = {
  items: T[];
  itemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  estimatedItemSize?: number;
  listRef?: React.RefObject<VariableSizeList>;
  sizeMapRef?: React.MutableRefObject<Map<string, number>>;
  outerRef?: React.Ref<HTMLDivElement>;
  onScroll?: (scrollOffset: number) => void;
  initialScrollOffset?: number;
  onScrollOffsetChange?: (offset: number, atBottom: boolean) => void;
  className?: string;
};

type ItemData<T> = {
  items: T[];
  itemKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  setSize: (index: number, size: number) => void;
};

const Outer = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { style?: React.CSSProperties }>((props, ref) => {
  const { style, ...rest } = props;
  return (
    <div
      ref={ref}
      {...rest}
      style={{
        ...style,
        overflowX: 'hidden',
        overflowY: 'auto'
      }}
    />
  );
});

Outer.displayName = 'VirtualizedOuter';

const createRow = <T,>() => {
  const Row: React.FC<{ index: number; style: React.CSSProperties; data: ItemData<T> }> = React.memo(({ index, style, data }) => {
    const { items, renderItem, setSize, itemKey } = data;
    const rowRef = useRef<HTMLDivElement>(null);
    const item = items[index];
    const itemKeyValue = item ? itemKey(item, index) : `missing-${index}`;

    useLayoutEffect(() => {
      if (!item) return;
      const el = rowRef.current;
      if (!el) return;
      const measure = () => {
        const height = el.getBoundingClientRect().height;
        if (height > 0) setSize(index, height);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => measure());
      observer.observe(el);
      return () => observer.disconnect();
    }, [index, itemKeyValue, item, setSize, itemKey]);

    if (!item) {
      return <div style={{ ...style, width: '100%', minWidth: 0 }} />;
    }
    return (
      <div style={{ ...style, width: '100%', minWidth: 0 }}>
        <div ref={rowRef} className="w-full box-border">{renderItem(item, index)}</div>
      </div>
    );
  });
  return Row;
};

export const VirtualizedMessageList = <T,>({
  items,
  itemKey,
  renderItem,
  estimatedItemSize = 80,
  listRef,
  sizeMapRef,
  outerRef,
  onScroll,
  initialScrollOffset,
  onScrollOffsetChange,
  className
}: VirtualizedMessageListProps<T>) => {
  const internalSizeMapRef = useRef(new Map<string, number>());
  const sizeMap = sizeMapRef ?? internalSizeMapRef;
  const innerListRef = useRef<VariableSizeList>(null);
  const resolvedListRef = listRef || innerListRef;
  const resetStateRef = useRef<{ raf: number | null; index: number | null }>({ raf: null, index: null });

  const setSize = (index: number, size: number) => {
    const item = items[index];
    if (!item) return;
    const key = itemKey(item, index);
    const prev = sizeMap.current.get(key);
    if (prev !== undefined && Math.abs(prev - size) <= 1) return;
    sizeMap.current.set(key, size);
    const state = resetStateRef.current;
    if (state.index === null || index < state.index) {
      state.index = index;
    }
    if (state.raf != null) return;
    state.raf = window.requestAnimationFrame(() => {
      const startIndex = resetStateRef.current.index ?? 0;
      resetStateRef.current.index = null;
      resetStateRef.current.raf = null;
      resolvedListRef.current?.resetAfterIndex(startIndex, true);
    });
  };

  const getSize = (index: number) => {
    const item = items[index];
    if (!item) return estimatedItemSize;
    const key = itemKey(item, index);
    return sizeMap.current.get(key) || estimatedItemSize;
  };

  const data = useMemo<ItemData<T>>(
    () => ({ items, itemKey, renderItem, setSize }),
    [items, itemKey, renderItem]
  );

  const Row = useMemo(() => createRow<T>(), []);

  React.useEffect(() => {
    return () => {
      const raf = resetStateRef.current.raf;
      if (raf != null) {
        window.cancelAnimationFrame(raf);
        resetStateRef.current.raf = null;
      }
    };
  }, []);

  return (
    <div className="h-full w-full min-w-0 overflow-x-hidden">
      <AutoSizer>
        {({ height, width }) => (
          <VariableSizeList
            ref={resolvedListRef}
            outerRef={outerRef}
            initialScrollOffset={initialScrollOffset ?? 0}
            outerElementType={Outer}
            height={height}
            width={width}
            itemCount={items.length}
            itemSize={getSize}
            itemKey={(index, data) => {
              const item = data.items[index] as any;
              if (!item) return `missing-${index}`;
              if (item?.key) return item.key;
              return itemKey(item, index);
            }}
            estimatedItemSize={estimatedItemSize}
            onScroll={({ scrollOffset }) => {
              onScroll?.(scrollOffset);
              if (typeof onScrollOffsetChange !== 'function') return;
              const el = (outerRef as React.RefObject<HTMLDivElement> | undefined)?.current;
              if (!el) return;
              const atBottom = el.scrollHeight - (el.scrollTop + el.clientHeight) < 24;
              onScrollOffsetChange(scrollOffset, atBottom);
            }}
            itemData={data}
            className={className}
          >
            {Row}
          </VariableSizeList>
        )}
      </AutoSizer>
    </div>
  );
};
