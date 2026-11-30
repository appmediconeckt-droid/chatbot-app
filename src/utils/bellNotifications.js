const isTrue = (value) => value === true || value === 1 || String(value || '').toLowerCase() === 'true';

// Older notification records and some deployed backends only identify a chat
// message with `type: message`; newer payloads use data.type=CHAT_MESSAGE.
// Requests and request-status updates remain valid bell notifications.
export const isOrdinaryChatMessageNotification = (notification = {}) => {
  const data = notification.data || notification.metadata || notification.meta || {};
  const type = String(notification.type || notification.category || '').toLowerCase();
  const dataType = String(data.type || data.notificationType || '').toUpperCase();
  const title = String(notification.title || notification.heading || '').toLowerCase();
  const requestStatus =
    isTrue(data.request) ||
    isTrue(data.accepted) ||
    isTrue(data.rejected) ||
    /chat request|request accepted|request rejected/.test(title);

  if (requestStatus) return false;
  return dataType === 'CHAT_MESSAGE' || type === 'message' || type === 'chat';
};

