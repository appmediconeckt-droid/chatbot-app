import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { displayDownloadNotification } from '../services/notificationService';

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const money = (value) => Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const dateTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const transactionTitle = (transaction) => {
  const isAppointment = Boolean(
    transaction?.appointmentId || transaction?.metadata?.appointmentId || transaction?.category === 'appointment',
  );
  return transaction?.counselorId?.fullName
    || (isAppointment && transaction?.metadata?.doctorName)
    || transaction?.description
    || 'Wallet transaction';
};

const transactionType = (transaction) => {
  const isCredit = transaction?.type === 'credit' || transaction?.type === 'refund';
  if (isCredit) return transaction?.status === 'completed' ? 'Credit' : 'Credit pending';
  return transaction?.status === 'completed' ? 'Debit' : 'Debit pending';
};

export const buildWalletReportHtml = ({ balance = 0, spendingTotal = 0, transactions = [], generatedAt = new Date() }) => {
  const rows = transactions.length
    ? transactions.map((transaction) => {
      const isCredit = transaction?.type === 'credit' || transaction?.type === 'refund';
      const completed = String(transaction?.status || '').toLowerCase() === 'completed';
      const amount = completed ? `${isCredit ? '+' : '−'}₹${money(transaction?.amount)}` : '—';
      return `<tr>
        <td>${escapeHtml(dateTime(transaction?.createdAt))}</td>
        <td><strong>${escapeHtml(transactionTitle(transaction))}</strong><br><span>${escapeHtml(transaction?.metadata?.sessionType || transaction?.category || 'Wallet')}</span></td>
        <td>${escapeHtml(transactionType(transaction))}</td>
        <td class="${isCredit && completed ? 'credit' : completed ? 'debit' : 'pending'}">${escapeHtml(amount)}</td>
        <td><span class="status">${escapeHtml(String(transaction?.status || 'unknown').toUpperCase())}</span></td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="5" class="empty">No transactions found.</td></tr>';

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 42px 38px; color: #0f172a; font-family: Arial, sans-serif; font-size: 11px; }
  .brand { color: #006b2c; font-size: 24px; font-weight: 800; letter-spacing: .3px; }
  .subtitle { color: #64748b; font-size: 11px; margin-top: 5px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #d9f3e2; padding-bottom: 18px; }
  .date { color: #64748b; text-align: right; line-height: 1.6; }
  .summary { display: flex; gap: 12px; margin: 22px 0; }
  .summaryCard { flex: 1; border: 1px solid #dbe5df; border-radius: 10px; padding: 13px; background: #f8fcf9; }
  .summaryLabel { color: #64748b; font-size: 9px; text-transform: uppercase; letter-spacing: .6px; }
  .summaryValue { color: #006b2c; font-size: 17px; font-weight: 800; margin-top: 6px; }
  h2 { font-size: 15px; margin: 12px 0 10px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #006b2c; color: white; font-size: 9px; padding: 9px 7px; text-align: left; text-transform: uppercase; }
  td { border-bottom: 1px solid #e8eef0; padding: 9px 7px; vertical-align: top; }
  td span { color: #64748b; font-size: 9px; }
  .credit { color: #059669; font-weight: 800; }
  .debit { color: #dc2626; font-weight: 800; }
  .pending { color: #a16207; font-weight: 700; }
  .status { color: #475569; background: #f1f5f9; border-radius: 4px; padding: 4px 5px; font-size: 8px; font-weight: 700; }
  .empty { color: #64748b; text-align: center; padding: 30px; }
  .footer { color: #94a3b8; border-top: 1px solid #e2e8f0; margin-top: 24px; padding-top: 12px; font-size: 9px; }
</style></head><body>
  <div class="top"><div><div class="brand">Humaeli</div><div class="subtitle">Wallet transaction statement</div></div><div class="date">Generated<br><strong>${escapeHtml(dateTime(generatedAt))}</strong></div></div>
  <div class="summary">
    <div class="summaryCard"><div class="summaryLabel">Available balance</div><div class="summaryValue">₹${money(balance)}</div></div>
    <div class="summaryCard"><div class="summaryLabel">Total spent</div><div class="summaryValue">₹${money(spendingTotal)}</div></div>
    <div class="summaryCard"><div class="summaryLabel">Transactions</div><div class="summaryValue">${transactions.length}</div></div>
  </div>
  <h2>Transaction history</h2>
  <table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="footer">This statement is generated from your Humaeli wallet history. Amounts are shown in Indian Rupees (₹).</div>
</body></html>`;
};

const safeFileName = (name) => String(name || 'Humaeli-Wallet-Report')
  .replace(/[^A-Za-z0-9_-]+/g, '_')
  .replace(/^_+|_+$/g, '') || 'Humaeli-Wallet-Report';

export const downloadWalletTransactionReport = async (data = {}) => {
  const printer = NativeModules.PrescriptionPrint;
  if (!printer?.createPdf) {
    const error = new Error('Wallet report needs the latest app version.');
    error.code = 'REPORT_UNAVAILABLE';
    throw error;
  }

  if (Platform.OS === 'android' && Platform.Version < 29) {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Storage permission is needed to download the report.');
  }

  const name = safeFileName(`Humaeli-Wallet-Report-${new Date().toISOString().slice(0, 10)}`);
  const cachePath = await printer.createPdf(buildWalletReportHtml(data), name);
  const folder = Platform.OS === 'android' ? RNFS.DownloadDirectoryPath : RNFS.DocumentDirectoryPath;
  let downloadPath = `${folder}/${name}.pdf`;
  for (let copy = 1; (await RNFS.exists(downloadPath)) && copy < 100; copy += 1) {
    downloadPath = `${folder}/${name} (${copy}).pdf`;
  }
  await RNFS.copyFile(cachePath, downloadPath);
  if (Platform.OS === 'android') await RNFS.scanFile(downloadPath).catch(() => {});

  try { await NativeModules.PdfFileOpener?.open?.(cachePath); } catch {}
  displayDownloadNotification({ fileName: `${name}.pdf`, openPath: cachePath, mimeType: 'application/pdf' }).catch(() => {});
  return downloadPath;
};
