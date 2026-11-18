
import React, { useCallback, useRef, useState } from 'react';
import { RefreshControl } from 'react-native';

export default function usePullToRefresh(reload, { color = '#0D9488', enabled = true } = {}) {
  const [refreshing, setRefreshing] = useState(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const busy = useRef(false);

  const onRefresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    try {
      await reloadRef.current?.();
    } catch (_error) {
      // The screen's own loader reports failures; the spinner just stops.
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, []);

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      enabled={enabled}
      colors={[color]}
      tintColor={color}
    />
  );

  return { refreshing, onRefresh, refreshControl };
}
