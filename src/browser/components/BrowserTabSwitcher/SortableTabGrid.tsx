import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  measure,
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';

import { moveInOrder, slotAt, slotOrigin, type GridShape } from '@/browser/tabs/tab-grid';
import { ds } from '@/design';
import { useRtl } from '@/localization';

export const TAB_GRID_COLUMNS = 2;
const COLUMNS = TAB_GRID_COLUMNS;
const LIFT_AFTER_MS = 380;
/** Less than this and the hold was for the options, not a move. */
const MOVE_SLOP = 10;
const SHIFT_MS = 180;
/** A lifted tile held this near the top or bottom of the screen scrolls the page, this much each frame. */
const PULL_EDGE = 72;
const PULL_STEP = 7;

export type SortableTabGridProps = {
  tabIds: readonly string[];
  /** One tile per tab, in the same order. */
  tiles: readonly ReactElement[];
  /** Drawn after the last tab ("New tab"); never moves out of the end. */
  trailing: ReactNode;
  /** A tile's height for its width. */
  tileHeight: (tileWidth: number) => number;
  /** The page's scroll view and how far it is scrolled: a drag near its edge scrolls it. */
  scroll: { ref: AnimatedRef<Animated.ScrollView>; y: SharedValue<number> };
  /** Pinned tabs come first and stay together: a drag never crosses this boundary. */
  pinnedCount: number;
  /** Hold and drag moves a tile. While false the tiles own their long-press. */
  dragEnabled: boolean;
  onDragChange: (dragging: boolean) => void;
  /** Dropped on another slot. */
  onDrop: (tabId: string, slot: number) => void;
  /** Held and let go without moving. */
  onHold: (tabId: string) => void;
  testID?: string;
};

/**
 * The Tabs screen's grid: two columns of page cards, 10 dp apart, that can be dragged to another place. Tiles are
 * placed by slot, so a drop and the list update that follows it draw the same picture (no jump). A tile held near the
 * top or bottom edge scrolls the page, as far as the grid goes.
 */
export const SortableTabGrid = memo(function SortableTabGrid({
  tabIds,
  tiles,
  trailing,
  tileHeight: tileHeightFor,
  scroll,
  pinnedCount,
  dragEnabled,
  onDragChange,
  onDrop,
  onHold,
  testID,
}: SortableTabGridProps) {
  const rtl = useRtl();
  const window = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [drops, setDrops] = useState(0);

  const width = measuredWidth ?? window.width - 2 * ds.space.screenX;
  const cellWidth = (width + ds.space.grid) / COLUMNS;
  const tileHeight = tileHeightFor(cellWidth - ds.space.grid);
  const cellHeight = tileHeight + ds.space.grid;
  const shapeNow = useMemo<GridShape>(
    () => ({ columns: COLUMNS, cellWidth, cellHeight, rtl: rtl.isRtl }),
    [cellHeight, cellWidth, rtl.isRtl],
  );
  const shape = useSharedValue(shapeNow);
  useEffect(() => {
    shape.value = shapeNow;
  }, [shape, shapeNow]);

  // The order on screen: the tabs' own, except while a tile is being dragged. Set again after every drop, so a drop
  // that changed nothing (or was corrected) puts the tiles back where the tabs really are.
  const order = useSharedValue<string[]>([...tabIds]);
  const idsKey = tabIds.join('|');
  useEffect(() => {
    order.value = idsKey ? idsKey.split('|') : [];
  }, [drops, idsKey, order]);

  // -1 up, 1 down, 0 not: while the lifted tile is near an edge, until the grid's own end is on screen.
  const gridRef = useAnimatedRef<Animated.View>();
  const pull = useSharedValue(0);
  const scrollRef = scroll.ref;
  const scrollY = scroll.y;
  const puller = useFrameCallback(() => {
    if (pull.value === 0) return;
    const page = measure(scrollRef);
    const grid = measure(gridRef);
    if (!page || !grid) return;
    const hidden = pull.value < 0 ? page.pageY - grid.pageY : grid.pageY + grid.height - (page.pageY + page.height);
    if (hidden <= 0) return;
    scrollTo(scrollRef, 0, Math.max(0, scrollY.value + pull.value * Math.min(PULL_STEP, hidden)), false);
  }, false);
  const handleDragChange = useCallback(
    (dragging: boolean) => {
      puller.setActive(dragging);
      onDragChange(dragging);
    },
    [onDragChange, puller],
  );

  const handleDrop = useCallback(
    (tabId: string, slot: number | null) => {
      handleDragChange(false);
      if (slot != null) onDrop(tabId, slot);
      setDrops((count) => count + 1);
    },
    [handleDragChange, onDrop],
  );

  const rows = Math.ceil((tabIds.length + 1) / COLUMNS);
  const last = slotOrigin(tabIds.length, shapeNow);
  const tileWidth = cellWidth - ds.space.grid;

  return (
    <Animated.View
      ref={gridRef}
      collapsable={false}
      testID={testID}
      onLayout={(event: LayoutChangeEvent) => setMeasuredWidth(event.nativeEvent.layout.width)}
      style={{ height: rows * cellHeight - ds.space.grid }}>
      {tiles.map((tile, index) => {
        const tabId = tabIds[index]!;
        const pinned = index < pinnedCount;
        return (
          <SortableTile
            key={tabId}
            tabId={tabId}
            index={index}
            min={pinned ? 0 : pinnedCount}
            max={pinned ? pinnedCount - 1 : tabIds.length - 1}
            width={tileWidth}
            height={tileHeight}
            shapeNow={shapeNow}
            shape={shape}
            order={order}
            scroll={scroll}
            pull={pull}
            enabled={dragEnabled}
            onDragChange={handleDragChange}
            onDrop={handleDrop}
            onHold={onHold}>
            {tile}
          </SortableTile>
        );
      })}
      <View style={{ position: 'absolute', left: last.x, top: last.y, width: tileWidth, height: tileHeight, flexDirection: 'row' }}>
        {trailing}
      </View>
    </Animated.View>
  );
});

type SortableTileProps = {
  tabId: string;
  index: number;
  min: number;
  max: number;
  width: number;
  height: number;
  shapeNow: GridShape;
  shape: SharedValue<GridShape>;
  order: SharedValue<string[]>;
  scroll: SortableTabGridProps['scroll'];
  pull: SharedValue<number>;
  enabled: boolean;
  onDragChange: (dragging: boolean) => void;
  onDrop: (tabId: string, slot: number | null) => void;
  onHold: (tabId: string) => void;
  children: ReactElement;
};

const SortableTile = memo(function SortableTile({
  tabId,
  index,
  min,
  max,
  width,
  height,
  shapeNow,
  shape,
  order,
  scroll,
  pull,
  enabled,
  onDragChange,
  onDrop,
  onHold,
  children,
}: SortableTileProps) {
  const [start] = useState(() => slotOrigin(index, shapeNow));
  const x = useSharedValue(start.x);
  const y = useSharedValue(start.y);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const scrollRef = scroll.ref;
  const scrollY = scroll.y;
  const lifted = useSharedValue(false);
  const moved = useSharedValue(false);

  // Not dragged: go to the slot the order gives. Another tile moving past slides it; a new grid size places it.
  useAnimatedReaction(
    () => {
      const { x: toX, y: toY } = slotOrigin(Math.max(0, order.value.indexOf(tabId)), shape.value);
      return { toX, toY, cellWidth: shape.value.cellWidth, cellHeight: shape.value.cellHeight, known: order.value.includes(tabId) };
    },
    (now, before) => {
      if (!now.known || lifted.value) return;
      if (before && before.toX === now.toX && before.toY === now.toY) return;
      const resized = !before || before.cellWidth !== now.cellWidth || before.cellHeight !== now.cellHeight;
      x.value = resized ? now.toX : withTiming(now.toX, { duration: SHIFT_MS });
      y.value = resized ? now.toY : withTiming(now.toY, { duration: SHIFT_MS });
    },
  );

  // Dragged: under the finger, which stays put on the screen while the page scrolls below it.
  useAnimatedReaction(
    () => (lifted.value ? { left: startX.value + fingerX.value, top: startY.value + fingerY.value + scrollY.value - startScroll.value } : null),
    (at) => {
      if (!at) return;
      x.value = at.left;
      y.value = at.top;
      const slot = slotAt(at.left, at.top, shape.value, min, max);
      if (order.value.indexOf(tabId) !== slot) order.value = moveInOrder(order.value, tabId, slot);
    },
  );

  const draggingRef = useRef(false);
  const begin = useCallback(() => {
    draggingRef.current = true;
    onDragChange(true);
    void Haptics.selectionAsync().catch(() => {});
  }, [onDragChange]);
  const finish = useCallback(
    (slot: number | null, held: boolean) => {
      draggingRef.current = false;
      onDrop(tabId, slot);
      if (held) onHold(tabId);
    },
    [onDrop, onHold, tabId],
  );
  // The tab was closed while its tile was held: the page must not stay locked.
  useEffect(
    () => () => {
      if (draggingRef.current) onDragChange(false);
    },
    [onDragChange],
  );

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .activateAfterLongPress(LIFT_AFTER_MS)
        .onStart(() => {
          lifted.value = true;
          moved.value = false;
          startX.value = x.value;
          startY.value = y.value;
          startScroll.value = scrollY.value;
          fingerX.value = 0;
          fingerY.value = 0;
          runOnJS(begin)();
        })
        .onUpdate((event) => {
          if (Math.abs(event.translationX) > MOVE_SLOP || Math.abs(event.translationY) > MOVE_SLOP) moved.value = true;
          fingerX.value = event.translationX;
          fingerY.value = event.translationY;
          const page = moved.value ? measure(scrollRef) : null;
          pull.value = !page
            ? 0
            : event.absoluteY < page.pageY + PULL_EDGE
              ? -1
              : event.absoluteY > page.pageY + page.height - PULL_EDGE
                ? 1
                : 0;
        })
        // Ended or cancelled (a call, the app switcher): a cancelled drag moves nothing.
        .onFinalize((_event, success) => {
          if (!lifted.value) return;
          lifted.value = false;
          pull.value = 0;
          const slot = order.value.indexOf(tabId);
          const to = slotOrigin(Math.max(0, slot), shape.value);
          x.value = withTiming(to.x, { duration: SHIFT_MS });
          y.value = withTiming(to.y, { duration: SHIFT_MS });
          runOnJS(finish)(success && moved.value && slot >= 0 ? slot : null, success && !moved.value);
        }),
    [begin, enabled, fingerX, fingerY, finish, lifted, moved, order, pull, scrollRef, scrollY, shape, startScroll, startX, startY, tabId, x, y],
  );

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: withTiming(lifted.value ? 1.06 : 1, { duration: 120 }) },
    ],
    zIndex: lifted.value ? 10 : 1,
    elevation: lifted.value ? 8 : 0,
  }));

  return (
    <GestureDetector gesture={drag}>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width, height, flexDirection: 'row' }, style]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
});
