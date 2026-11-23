import { useEffect, useRef } from 'react';
import socketService from '../../../../../../services/socketService';
import { isAcceptedCallStatus } from './streamCallUtils';

// The server tells the caller the moment the other side accepts — the same
// socket events the web listens to: `call_accepted` ({ callId }) and
// `call-status-update` ({ status, callId }). The caller's ringback stops on
// them instantly, instead of waiting for the other side's media to join (2-4 s
// from the web) or for the next status poll.
const sameCall = (payload, callId) => {
  const ids = [payload?.callId, payload?.id, payload?._id, payload?.call?.id, payload?.call?._id, payload?.call?.callId]
    .filter(Boolean)
    .map(String);
  // An event without an id belongs to the call that is ringing.
  return ids.length === 0 || ids.includes(String(callId));
};

export default function useCallAcceptedSignal({ active, callId, onAccepted }) {
  const onAcceptedRef = useRef(onAccepted);
  onAcceptedRef.current = onAccepted;

  useEffect(() => {
    if (!active || !callId) return undefined;
    let cancelled = false;
    const offs = [];

    const handleAccepted = (payload = {}) => {
      if (!cancelled && sameCall(payload, callId)) onAcceptedRef.current?.();
    };
    const handleStatus = (payload = {}) => {
      const status = payload?.status || payload?.call?.status;
      if (!cancelled && isAcceptedCallStatus(status) && sameCall(payload, callId)) onAcceptedRef.current?.();
    };

    (async () => {
      try {
        const offAccepted = await socketService.on('call_accepted', handleAccepted);
        const offStatus = await socketService.on('call-status-update', handleStatus);
        if (cancelled) { offAccepted?.(); offStatus?.(); return; }
        offs.push(offAccepted, offStatus);
      } catch (_) {
        // No socket: the modal's status poll still catches the accept.
      }
    })();

    return () => {
      cancelled = true;
      offs.forEach((off) => { try { off?.(); } catch (_) { /* ignore */ } });
    };
  }, [active, callId]);
}
