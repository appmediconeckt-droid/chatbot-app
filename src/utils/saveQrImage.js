
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { displayDownloadNotification } from '../services/notificationService';

// Resolves the saved file name; throws when the file couldn't be written.
export const saveQrImage = async (dataUrl, baseName) => {
  const base64 = String(dataUrl || '').split(',')[1];
  if (!base64) throw new Error('No QR to save.');
  const fileName = `${baseName}.png`;
  const dir = Platform.OS === 'android' ? RNFS.DownloadDirectoryPath : RNFS.DocumentDirectoryPath;
  const path = `${dir}/${fileName}`;
  await RNFS.writeFile(path, base64, 'base64');
  if (Platform.OS === 'android') RNFS.scanFile(path).catch(() => {});

  const cachePath = `${RNFS.CachesDirectoryPath}/${fileName}`;
  await RNFS.writeFile(cachePath, base64, 'base64').catch(() => {});
  displayDownloadNotification({ fileName, openPath: cachePath, mimeType: 'image/png' }).catch(() => {});
  return fileName;
};

export default saveQrImage;
