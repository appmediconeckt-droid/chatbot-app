export const isNotificationOnlyCallResponse = (responseData = {}) => {
  const callData = responseData?.callData || {};
  const status = String(responseData?.status || callData?.status || '')
    .trim()
    .toLowerCase();
  const presentation = String(responseData?.presentation || callData?.presentation || '')
    .trim()
    .toLowerCase();

  return (
    responseData?.queued === true ||
    responseData?.notificationOnly === true ||
    responseData?.receiverOffline === true ||
    responseData?.initiatorOffline === true ||
    status === 'notification_only' ||
    presentation === 'notification_only'
  );
};

export const getNotificationOnlyCallMessage = (
  responseData = {},
  fallbackName = 'the other person',
) => {
  if (responseData?.message) return responseData.message;

  const receiverName =
    responseData?.callData?.receiver?.displayName ||
    responseData?.callData?.receiver?.fullName ||
    fallbackName;

  if (responseData?.initiatorOffline) {
    return 'You need to be online before starting a call. A notification was sent instead.';
  }

  return `${receiverName} is offline. A notification was sent instead of starting the call.`;
};

export const getPendingCallResponseData = (error) => {
  const data = error?.response?.data || {};
  const callData = data?.callData || data?.call || {};
  const status = String(data?.status || callData?.status || '').trim().toLowerCase();
  const callId = data?.callId || callData?.callId || callData?.id || callData?._id;

  if (!callId || !['pending', 'ringing', 'waiting', 'requested'].includes(status)) {
    return null;
  }

  return {
    ...data,
    success: true,
    callId,
    roomId: data?.roomId || callData?.roomId || callId,
    callData: data?.callData || data?.call || {
      ...callData,
      id: callData?.id || callId,
      callId,
      roomId: data?.roomId || callData?.roomId || callId,
      status,
    },
  };
};

export const isRecipientSessionInactiveError = (error) => {
  const data = error?.response?.data || error || {};
  return (
    error?.response?.status === 409 &&
    String(data?.code || '').trim().toUpperCase() === 'RECIPIENT_SESSION_INACTIVE'
  );
};

export const getCallInitiationErrorMessage = (
  error,
  fallback = 'Unable to start the call. Please try again later.',
) => {
  if (isRecipientSessionInactiveError(error)) {
    return 'The recipient is currently offline or unavailable. Please try again when they are online.';
  }

  return (
    error?.response?.data?.error ||
    error?.response?.data?.message ||
    error?.message ||
    fallback
  );
};
