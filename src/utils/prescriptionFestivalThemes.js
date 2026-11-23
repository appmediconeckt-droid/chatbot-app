import { Image } from 'react-native';
import RNFS from 'react-native-fs';

// tone that keeps the text crisp.
export const PRESCRIPTION_FESTIVAL_THEMES = [
  ['default_general', 'General', require('../image/prescription-themes/default_general.png'), require('../image/prescription-themes/print/default_general.jpg'), 1],
  ['baisakhi', 'Baisakhi', require('../image/prescription-themes/baisakhi.png'), require('../image/prescription-themes/print/baisakhi.jpg'), 0.3],
  ['christmas', 'Christmas', require('../image/prescription-themes/christmas.png'), require('../image/prescription-themes/print/christmas.jpg'), 0.32],
  ['diwali', 'Diwali', require('../image/prescription-themes/diwali.png'), require('../image/prescription-themes/print/diwali.jpg'), 0.65],
  ['dussehra', 'Dussehra', require('../image/prescription-themes/dussehra.png'), require('../image/prescription-themes/print/dussehra.jpg'), 0.42],
  ['eid', 'Eid', require('../image/prescription-themes/eid.png'), require('../image/prescription-themes/print/eid.jpg'), 0.7],
  ['ganesh_chaturthi', 'Ganesh Chaturthi', require('../image/prescription-themes/ganesh_chaturthi.png'), require('../image/prescription-themes/print/ganesh_chaturthi.jpg'), 0.6],
  ['holi', 'Holi', require('../image/prescription-themes/holi.png'), require('../image/prescription-themes/print/holi.jpg'), 0.38],
  ['independence_day', 'Independence Day', require('../image/prescription-themes/independence_day.png'), require('../image/prescription-themes/print/independence_day.jpg'), 0.4],
  ['janmashtami', 'Janmashtami', require('../image/prescription-themes/janmashtami.png'), require('../image/prescription-themes/print/janmashtami.jpg'), 0.48],
  ['makar_sankranti', 'Makar Sankranti', require('../image/prescription-themes/makar_sankranti.png'), require('../image/prescription-themes/print/makar_sankranti.jpg'), 0.5],
  ['navratri', 'Navratri', require('../image/prescription-themes/navratri.png'), require('../image/prescription-themes/print/navratri.jpg'), 0.6],
  ['new_year', 'New Year', require('../image/prescription-themes/new_year.png'), require('../image/prescription-themes/print/new_year.jpg'), 0.45],
  ['raksha_bandhan', 'Raksha Bandhan', require('../image/prescription-themes/raksha_bandhan.png'), require('../image/prescription-themes/print/raksha_bandhan.jpg'), 0.5],
  ['republic_day', 'Republic Day', require('../image/prescription-themes/republic_day.png'), require('../image/prescription-themes/print/republic_day.jpg'), 0.38],
].map(([id, label, image, print, opacity]) => ({ id, label, image, print, opacity }));

export const DEFAULT_PRESCRIPTION_THEME_ID = 'default_general';

export const getPrescriptionFestivalTheme = id =>
  PRESCRIPTION_FESTIVAL_THEMES.find(theme => theme.id === (id || DEFAULT_PRESCRIPTION_THEME_ID)) ||
  PRESCRIPTION_FESTIVAL_THEMES[0];

export const prescriptionThemeOpacity = id => getPrescriptionFestivalTheme(id).opacity ?? 1;

// The theme picked for a consultant prescription (stored under a few names).
export const prescriptionThemeIdOf = item =>
  item?.festivalTheme ||
  item?.prescriptionTheme ||
  item?.theme ||
  item?.selectedTheme ||
  DEFAULT_PRESCRIPTION_THEME_ID;


const readAssetBase64 = async (asset, key, ext) => {
  const uri = Image.resolveAssetSource(asset)?.uri || '';
  if (/^https?:/i.test(uri)) {
    const path = `${RNFS.CachesDirectoryPath}/rx-theme-${key}.${ext}`;
    const result = await RNFS.downloadFile({ fromUrl: uri, toFile: path }).promise;
    return result.statusCode === 200 ? RNFS.readFile(path, 'base64') : '';
  }
  if (/^file:/i.test(uri)) return RNFS.readFile(uri.replace(/^file:\/\//i, ''), 'base64');
  return uri ? RNFS.readFileRes(`${uri}.${ext}`, 'base64') : '';
};

const themeDataUris = new Map();
export const prescriptionThemeDataUri = async themeId => {
  const theme = getPrescriptionFestivalTheme(themeId);
  if (themeDataUris.has(theme.id)) return themeDataUris.get(theme.id);
  const sources = [
    [theme.print, `${theme.id}-print`, 'jpg', 'image/jpeg'],
    [theme.image, theme.id, 'png', 'image/png'],
  ];
  for (const [asset, key, ext, mime] of sources) {
    try {
      const base64 = asset ? await readAssetBase64(asset, key, ext) : '';
      if (base64) {
        const dataUri = `data:${mime};base64,${base64}`;
        themeDataUris.set(theme.id, dataUri);
        return dataUri;
      }
    } catch {
      // Try the next source.
    }
  }
  return '';
};
