import * as Haptics from 'expo-haptics';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { moveInOrder, slotAt, slotOrigin, type GridShape } from '@/browser/tabs/tab-grid';
import { ds } from '@/design';
import { useRtl } from '@/localization';

const COLUMNS = 3;
const LIFT_AFTER_MS = 380;
/** Less than this and the hold was for the options, not a move. */
const MOVE_SLOP = 10;
const SHIFT_MS = 180;

export type SortableTabGridProps = {
  tabIds: readonly string[];
  /** One tile per tab, in the same order. */
  tiles: readonly ReactElement[];
  /** Drawn after the last tab ("New"); never moves out of the end. */
  trailing: ReactNode;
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
 * The design's tile grid (DsTileGrid's look: 3 columns, 10 dp gaps) whose tab tiles can be dragged to another place.
 * Tiles are placed by slot, so a drop and the list update that follows it draw the same picture (no jump).
 * A browser holds at most MAX_OPEN_TABS tabs — a few rows — so the page doesn't scroll during a drag.
 */
export const SortableTabGrid = memo(function SortableTabGrid({
  tabIds,
  tiles,
  trailing,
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
  const [tileHeight, setTileHeight] = useState<number>(ds.size.tile);
  const [drops, setDrops] = useState(0);

  const width = measuredWidth ?? window.width - 2 * ds.space.screenX;
  const cellWidth = (width + ds.space.grid) / COLUMNS;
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

  const handleDrop = useCallback(
    (tabId: string, slot: number | null) => {
      onDragChange(false);
      if (slot != null) onDrop(tabId, slot);
      setDrops((count) => count + 1);
    },
    [onDragChange, onDrop],
  );

  const rows = Math.ceil((tabIds.length + 1) / COLUMNS);
  const last = slotOrigin(tabIds.length, shapeNow);
  const tileWidth = cellWidth - ds.space.grid;

  return (
    <View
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
            enabled={dragEnabled}
            onDragChange={onDragChange}
            onDrop={handleDrop}
            onHold={onHold}>
            {tile}
          </SortableTile>
        );
      })}
      {/* A row, as in DsTileGrid: the tile fills the width and its height is its content's (large font sizes). */}
      <View
        onLayout={(event: LayoutChangeEvent) => setTileHeight(Math.max(ds.size.tile, event.nativeEvent.layout.height))}
        style={{ position: 'absolute', left: last.x, top: last.y, width: tileWidth, flexDirection: 'row' }}>
        {trailing}
      </View>
    </View>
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
          runOnJS(begin)();
        })
        .onUpdate((event) => {
          if (Math.abs(event.translationX) > MOVE_SLOP || Math.abs(event.translationY) > MOVE_SLOP) moved.value = true;
          x.value = startX.value + event.translationX;
          y.value = startY.value + event.translationY;
          const slot = slotAt(x.value, y.value, shape.value, min, max);
          if (order.value.indexOf(tabId) !== slot) order.value = moveInOrder(order.value, tabId, slot);
        })
        // Ended or cancelled (a call, the app switcher): a cancelled drag moves nothing.
        .onFinalize((_event, success) => {
          if (!lifted.value) return;
          lifted.value = false;
          const slot = order.value.indexOf(tabId);
          const to = slotOrigin(Math.max(0, slot), shape.value);
          x.value = withTiming(to.x, { duration: SHIFT_MS });
          y.value = withTiming(to.y, { duration: SHIFT_MS });
          runOnJS(finish)(success && moved.value && slot >= 0 ? slot : null, success && !moved.value);
        }),
    [begin, enabled, finish, lifted, max, min, moved, order, shape, startX, startY, tabId, x, y],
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
