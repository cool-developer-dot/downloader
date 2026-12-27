import { memo, useCallback, useRef } from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';

import { useRtl } from '@/localization';

/**
 * A row that scrolls sideways. In Urdu it runs from the right: a mirrored row alone would open at its far end, with
 * the first item cut off or out of sight.
 */
export const DsRowScroll = memo(function DsRowScroll({ contentContainerStyle, children, ...rest }: ScrollViewProps) {
  const rtl = useRtl();
  const ref = useRef<ScrollView>(null);
  const touched = useRef(false);
  const toStart = useCallback(() => {
    if (rtl.isRtl && !touched.current) ref.current?.scrollToEnd({ animated: false });
  }, [rtl.isRtl]);
  return (
    <ScrollView
      showsHorizontalScrollIndicator={false}
      {...rest}
      ref={ref}
      horizontal
      onLayout={toStart}
      onContentSizeChange={toStart}
      onScrollBeginDrag={() => {
        touched.current = true;
      }}
      contentContainerStyle={[contentContainerStyle, { flexDirection: rtl.rowDirection }]}>
      {children}
    </ScrollView>
  );
});
