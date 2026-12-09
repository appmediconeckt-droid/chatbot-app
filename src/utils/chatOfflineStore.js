import AsyncStorage from '@react-native-async-storage/async-storage';

const PENDING_MESSAGES_PREFIX = 'chatPendingMessages:';
const CACHED_MESSAGES_PREFIX = 'chatCachedMessages:';

const storageKey = (chatId) => `${PENDING_MESSAGES_PREFIX}${String(chatId || 'unknown')}`;
const cacheKey = (chatId) => `${CACHED_MESSAGES_PREFIX}${String(chatId || 'unknown')}`;

const readQueue = async (chatId) => {
  try {
    const stored = await AsyncStorage.getItem(storageKey(chatId));
    const parsed = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
};

const writeQueue = async (chatId, queue) => {
  await AsyncStorage.setItem(storageKey(chatId), JSON.stringify(queue));
};

export const getCachedChatMessages = async (chatId) => {
  try {
    const stored = await AsyncStorage.getItem(cacheKey(chatId));
    const parsed = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
};

export const saveCachedChatMessages = async (chatId, messages) => {
  await AsyncStorage.setItem(cacheKey(chatId), JSON.stringify(Array.isArray(messages) ? messages : []));
};

export const clearCachedChatMessages = async (chatId) => {
  await AsyncStorage.removeItem(cacheKey(chatId));
};

export const getPendingChatMessages = readQueue;

export const enqueueChatMessage = async (chatId, message) => {
  const queue = await readQueue(chatId);
  const next = [
    ...queue.filter((item) => String(item.id) !== String(message.id)),
    message,
  ];
  await writeQueue(chatId, next);
  return next;
};

export const removePendingChatMessage = async (chatId, messageId) => {
  const queue = await readQueue(chatId);
  const next = queue.filter((item) => String(item.id) !== String(messageId));
  if (next.length) await writeQueue(chatId, next);
  else await AsyncStorage.removeItem(storageKey(chatId));
  return next;
};
