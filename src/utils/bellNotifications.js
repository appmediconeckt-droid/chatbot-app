import { blockNoticeKind } from './chatSafety';

const isTrue = (value) => value === true || value === 1 || String(value || '').toLowerCase() === 'true';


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

// Block / unblock status is a hidden chat signal. It may arrive as a normal
// message notification, a generic chat update, or with the text nested in
// notification metadata, so inspect every user-facing text field.
export const isBlockStatusNotification = (notification = {}) => {
  const data = notification.data || notification.metadata || notification.meta || {};
  return [
    notification.title,
    notification.heading,
    notification.message,
    notification.body,
    notification.content,
    notification.text,
    data.title,
    data.heading,
    data.message,
    data.body,
    data.content,
    data.text,
  ].some((value) => blockNoticeKind(value));
};
