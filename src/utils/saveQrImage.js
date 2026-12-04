
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { displayDownloadNotification } from '../services/notificationService';

const safeFileName = (baseName) => {
  const safeBaseName = String(baseName || 'qr-code')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'qr-code';
  return { safeBaseName, fileName: `${safeBaseName}.png` };
};

const saveBase64Image = async (base64, baseName, notificationPath) => {
  if (!base64) throw new Error('No QR to save.');
  const { fileName } = safeFileName(baseName);

  if (Platform.OS === 'android' && Platform.Version >= 29) {
    const nativeSave = NativeModules.PdfFileOpener?.saveImageToDownloads;
    if (nativeSave) {
      await nativeSave(base64, fileName);
    } else {
      // Keep a fallback for an older APK whose native module predates this
      // method; the next build uses MediaStore and works with scoped storage.
      const path = `${RNFS.DownloadDirectoryPath}/${fileName}`;
      await RNFS.writeFile(path, base64, 'base64');
      await RNFS.scanFile(path).catch(() => {});
    }
  } else {
    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
      );
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new Error('Storage permission is needed to download the QR.');
      }
    }
    const dir = Platform.OS === 'android' ? RNFS.DownloadDirectoryPath : RNFS.DocumentDirectoryPath;
    const path = `${dir}/${fileName}`;
    await RNFS.writeFile(path, base64, 'base64');
    if (Platform.OS === 'android') await RNFS.scanFile(path).catch(() => {});
  }

  const cachePath = notificationPath || `${RNFS.CachesDirectoryPath}/${fileName}`;
  if (!notificationPath) await RNFS.writeFile(cachePath, base64, 'base64').catch(() => {});
  displayDownloadNotification({ fileName, openPath: cachePath, mimeType: 'image/png' }).catch(() => {});
  return fileName;
};

export const saveQrImage = async (dataUrl, baseName) => {
  const base64 = String(dataUrl || '').split(',')[1];
  return saveBase64Image(base64, baseName);
};

export const saveQrCard = async (dataUrl, baseName, cardOptions = {}) => {
  const base64 = String(dataUrl || '').split(',')[1];
  if (!base64) throw new Error('No QR to save.');
  const native = NativeModules.PdfFileOpener;
  const { safeBaseName } = safeFileName(baseName);

  if (Platform.OS !== 'android' || !native?.createQrCard) {
    return saveBase64Image(base64, baseName);
  }

  const rawPath = `${RNFS.CachesDirectoryPath}/${safeBaseName}-raw.png`;
  await RNFS.writeFile(rawPath, base64, 'base64');
  const cardPath = await native.createQrCard({
    ...cardOptions,
    qrPath: rawPath,
    fileName: safeBaseName,
  });
  const cardBase64 = await RNFS.readFile(cardPath, 'base64');
  return saveBase64Image(cardBase64, safeBaseName, cardPath);
};

export default saveQrImage;
