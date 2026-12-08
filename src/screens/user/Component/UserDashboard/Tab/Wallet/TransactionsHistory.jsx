import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Image,
  SectionList,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import LinearGradient from 'react-native-linear-gradient';
import axiosInstance from '../../../../../../axiosConfig';
import PATIENT from '../../../../../../theme/palette';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import displayLocale from '../../../../../../utils/displayLocale';
import {
  loadUnverifiedTopups,
  reconcileUnverifiedTopups,
  withoutAbandonedTopups,
} from '../../../../../../utils/walletTopupStatus';
import { downloadWalletTransactionReport } from '../../../../../../utils/walletTransactionReport';

const FILTERS = [
  { id: 'All', label: 'All' },
  { id: 'Added', label: 'Added' },
  { id: 'Sessions', label: 'Sessions' },
  { id: 'Pending', label: 'Pending' },
];

const PAGE_SIZE = 20;

const money = (n) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// profilePhoto can be a plain string OR { url, publicId } — normalize to a string.
const photoOf = (counselor) => {
  const raw = counselor?.profilePhoto;
  if (!raw) return null;
  const uri = typeof raw === 'string' ? raw : raw.url || raw.secure_url;
  return uri ? String(uri) : null;
};

const statusStyle = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return { label: 'COMPLETED', color: '#10b981' };
  if (s === 'pending') return { label: 'PENDING', color: '#f59e0b' };
  if (s === 'failed') return { label: 'FAILED', color: '#ef4444' };  return { label: s.toUpperCase() || 'UNKNOWN', color: '#94a3b8' };
};

const TransactionsHistory = ({ navigation }) => {
  const { t } = useLanguageRender();
  const [activeFilter, setActiveFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [spendingSummary, setSpendingSummary] = useState({ total: 0, breakdown: [] });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
  });
  const [loading, setLoading] = useState(true);
  // After the first answer the list stays on screen: a filter chip or search
  // only shows a small loader under the chips, so the search field keeps its
  // focus and the screen doesn't blank out to a spinner.
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [error, setError] = useState(null);
  const requestSeqRef = useRef(0);

  const buildParams = useCallback((page) => {
    const params = { page, limit: PAGE_SIZE };
    const q = searchQuery.trim();
    if (q) params.search = q;
    // "Added" means money that actually reached the wallet, so abandoned
    // (pending) top-ups are excluded; they stay under "Pending".
    if (activeFilter === 'Added') {
      params.type = 'credit';
      params.status = 'completed';
    }
    if (activeFilter === 'Sessions') params.type = 'debit';
    if (activeFilter === 'Pending') params.status = 'pending';
    return params;
  }, [activeFilter, searchQuery]);

  const fetchWallet = useCallback(async ({ page = 1, silent = false, pageChange = false } = {}) => {
    const requestId = requestSeqRef.current + 1;
    requestSeqRef.current = requestId;
    const isCurrentRequest = () => requestId === requestSeqRef.current;

    if (pageChange) {
      setLoadingMore(true);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      await reconcileUnverifiedTopups();
      const [res, unverifiedTopups] = await Promise.all([
        axiosInstance.get('/api/wallet/data', { params: buildParams(page) }),
        loadUnverifiedTopups(),
      ]);
      if (!isCurrentRequest()) return;
      // Top-ups the user backed out of stay "pending" on the server; they
      // never happened, so they are left out of the history.
      const rawTransactions = Array.isArray(res?.data?.transactions) ? res.data.transactions : [];
      const nextTransactions = withoutAbandonedTopups(rawTransactions, unverifiedTopups);
      const hiddenCount = rawTransactions.length - nextTransactions.length;
      setBalance(Number(res?.data?.balance || 0));
      setTransactions(nextTransactions);
      setSpendingSummary(res?.data?.spendingSummary || { total: 0, breakdown: [] });
      const serverPagination = res?.data?.pagination;
      setPagination(serverPagination ? {
        ...serverPagination,
        total: Math.max(0, Number(serverPagination.total || 0) - hiddenCount),
      } : {
        page,
        limit: PAGE_SIZE,
        total: nextTransactions.length,
        totalPages: 1,
        hasNextPage: false,
      });
    } catch (e) {
      if (!isCurrentRequest()) return;
      console.error('Wallet fetch failed', e?.response?.status, e?.message);
      setError('Could not load transactions.');
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
        setHasLoaded(true);
      }
    }
  }, [buildParams]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchWallet({ page: 1 });
    }, searchQuery.trim() ? 350 : 0);
    return () => clearTimeout(timeout);
  }, [fetchWallet, searchQuery]);

  const refreshWallet = useCallback(() => {
    setRefreshing(true);
    fetchWallet({ page: 1, silent: true });
  }, [fetchWallet]);

  const loadNextPage = useCallback(() => {
    if (loading || refreshing || loadingMore || !pagination.hasNextPage) return;
    fetchWallet({ page: pagination.page + 1, pageChange: true, silent: true });
  }, [fetchWallet, loading, loadingMore, pagination.hasNextPage, pagination.page, refreshing]);

  const loadPreviousPage = useCallback(() => {
    if (loading || refreshing || loadingMore || pagination.page <= 1) return;
    fetchWallet({ page: pagination.page - 1, pageChange: true, silent: true });
  }, [fetchWallet, loading, loadingMore, pagination.page, refreshing]);

  const downloadReport = useCallback(async () => {
    if (downloadingReport) return;
    if (!pagination.total && !transactions.length) {
      Alert.alert(t('No transactions found.'), t('There is no wallet history available to download.'));
      return;
    }

    setDownloadingReport(true);
    try {
      await reconcileUnverifiedTopups();
      const unverifiedTopups = await loadUnverifiedTopups();
      const totalPagesToFetch = Math.max(1, Number(pagination.totalPages || 1));
      const responses = await Promise.all(
        Array.from({ length: totalPagesToFetch }, (_, index) => (
          axiosInstance.get('/api/wallet/data', { params: buildParams(index + 1) })
        )),
      );
      const reportTransactions = responses.flatMap((response) => {
        const rawTransactions = Array.isArray(response?.data?.transactions) ? response.data.transactions : [];
        return withoutAbandonedTopups(rawTransactions, unverifiedTopups);
      });
      const reportBalance = Number(responses[0]?.data?.balance ?? balance);
      const reportSpending = Number(responses[0]?.data?.spendingSummary?.total ?? spendingSummary.total ?? 0);
      const path = await downloadWalletTransactionReport({
        balance: reportBalance,
        spendingTotal: reportSpending,
        transactions: reportTransactions,
      });
      Alert.alert(t('Report downloaded'), `${path.split(/[\\/]/).pop()} ${t('is saved in your Downloads folder.')}`);
    } catch (downloadError) {
      console.error('Wallet report download failed:', downloadError?.message);
      Alert.alert(t('Download failed'), downloadError?.message || t('Could not download the wallet report. Please try again.'));
    } finally {
      setDownloadingReport(false);
    }
  }, [balance, buildParams, downloadingReport, pagination.total, pagination.totalPages, spendingSummary.total, t, transactions.length]);

  // Group into month sections, newest first.
  const sections = useMemo(() => {
    const byMonth = new Map();
    [...transactions]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .forEach((tx) => {
        const d = new Date(tx.createdAt);
        const key = Number.isNaN(d.getTime())
          ? 'Unknown'
          : d.toLocaleDateString(displayLocale('en-US'), { month: 'long', year: 'numeric' });
        if (!byMonth.has(key)) byMonth.set(key, []);
        byMonth.get(key).push(tx);
      });
    return Array.from(byMonth.entries()).map(([month, items]) => ({ month, data: items }));
  }, [transactions]);

  const totalTransactions = Number(pagination.total || transactions.length || 0);
  const currentPage = Number(pagination.page || 1);
  const totalPages = Math.max(1, Number(pagination.totalPages || 1));
  const pageLimit = Math.max(1, Number(pagination.limit || PAGE_SIZE));
  const showingStart = totalTransactions ? ((currentPage - 1) * pageLimit) + 1 : 0;
  const showingEnd = totalTransactions ? Math.min(totalTransactions, showingStart + transactions.length - 1) : 0;

  const renderTransaction = (tx) => {
    const isCredit = tx.type === 'credit' || tx.type === 'refund';
    const counselor = tx.counselorId;
    const photo = photoOf(counselor);
    // A doctor appointment paid from the wallet (debit) or refunded to it (credit).
    const appointment = Boolean(tx.appointmentId || tx.metadata?.appointmentId || tx.category === 'appointment');
    const title = counselor?.fullName || (appointment && tx.metadata?.doctorName) || tx.description || 'Transaction';
    const st = statusStyle(tx.status);
    // Pending / failed transactions moved no money: muted, no +/- sign.
    const isSettled = String(tx.status || '').toLowerCase() === 'completed';

    const d = new Date(tx.createdAt);
    const dateLabel = d.toLocaleDateString(displayLocale('en-US'), { month: 'short', day: 'numeric' });
    const timeLabel = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const sessionType = tx.metadata?.sessionType;
    const mins = tx.metadata?.billedMinutes;
    const subtitle = appointment
      ? `${dateLabel} • ${timeLabel} • ${isCredit ? 'Appointment refund' : 'Doctor appointment'}`
      : isCredit
        ? `${dateLabel} • ${timeLabel} • ${isSettled ? 'Top-up' : 'Top-up not completed'}`
        : `${dateLabel} • ${sessionType ? `${sessionType} ` : ''}${mins != null ? `${mins} min` : ''}`.trim();

    return (
      <View key={tx._id} style={s.transactionItem}>
        <View style={s.transactionLeft}>
          {photo ? (
            <Image source={{ uri: photo }} style={s.avatarPhoto} />
          ) : (
            <View style={[s.transactionIcon, { backgroundColor: isCredit ? '#E6F6EC' : '#EEF2FF' }]}>
              <MaterialCommunityIcons
                name={appointment ? 'stethoscope' : isCredit ? 'bank-transfer-in' : sessionType === 'chat' ? 'message-text' : 'heart-pulse'}
                size={22}
                color={isCredit ? PATIENT.primary : '#4F46E5'}
              />
            </View>
          )}
          <View style={s.transactionDetails}>
            <Text style={s.transactionName} numberOfLines={1}>{title}</Text>
            <Text style={s.transactionSubtitle} numberOfLines={1}>{subtitle}</Text>
          </View>
        </View>

        <View style={s.transactionRight}>
          <Text style={[s.transactionAmount, isCredit && isSettled && s.amountGreen, !isSettled && s.amountMuted]}>
            {!isSettled ? '' : isCredit ? '+' : '−'}₹{money(tx.amount)}
          </Text>
          <View style={[s.statusBadge, { backgroundColor: `${st.color}20` }]}>
            <Text style={[s.statusText, { color: st.color }]}>{t(st.label)}</Text>
          </View>
        </View>
      </View>
    );
  };

  const renderHeader = () => (
    <>
      <View style={s.totalCard}>
        <LinearGradient
          colors={[PATIENT.gradientFrom, PATIENT.gradientTo]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={s.totalGradient}
        >
          <View style={s.totalContent}>
            <Text style={s.totalLabel}>{t('Available Balance')}</Text>
            <Text style={s.totalAmount}>₹{money(balance)}</Text>
            <View style={s.savingsRow}>
              <MaterialCommunityIcons name="chart-line" size={16} color="#ffffff" />
              <Text style={s.savingsText}>₹{money(spendingSummary.total)} spent so far</Text>
            </View>
          </View>
        </LinearGradient>
      </View>

      <View style={s.searchBar}>
        <Ionicons name="search" size={18} color="#94a3b8" />
        <TextInput
          style={s.searchInput}
          placeholder={t('Search transactions, consultants...')}
          placeholderTextColor="#cbd5e1"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Ionicons name="close-circle" size={16} color="#cbd5e1" />
          </TouchableOpacity>
        )}
      </View>

      <View style={s.filterChips}>
        {FILTERS.map((f) => {
          const active = activeFilter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              style={[s.filterChip, active && s.filterChipActive]}
              onPress={() => setActiveFilter(f.id)}
              activeOpacity={0.85}
            >
              {active && <Ionicons name="checkmark" size={14} color="#ffffff" style={{ marginRight: 4 }} />}
              <Text style={[s.filterChipText, active && s.filterChipTextActive]}>{t(f.label)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading && hasLoaded && (
        <View style={s.filterLoader}>
          <ActivityIndicator size="small" color={PATIENT.primary} />
          <Text style={s.footerText}>{t('Updating...')}</Text>
        </View>
      )}

      {pagination.total > 0 && (
        <Text style={s.paginationSummary}>
          Showing {showingStart}-{showingEnd} of {pagination.total} transactions
        </Text>
      )}
    </>
  );

  const renderFooter = () => {
    if (loadingMore) {
      return (
        <View style={s.footerLoader}>
          <ActivityIndicator size="small" color={PATIENT.primary} />
          <Text style={s.footerText}>{t('Loading page...')}</Text>
        </View>
      );
    }
    if (sections.length === 0 || totalPages <= 1) {
      return <View style={{ height: 30 }} />;
    }
    return (
      <View style={s.paginationFooter}>
        <TouchableOpacity
          style={[s.pageBtn, currentPage <= 1 && s.pageBtnDisabled]}
          onPress={loadPreviousPage}
          disabled={currentPage <= 1}
          activeOpacity={0.85}
          accessibilityLabel={t('Previous page')}
        >
          <Ionicons name="chevron-back" size={16} color={currentPage <= 1 ? '#94a3b8' : PATIENT.primary} />
        </TouchableOpacity>

        <Text style={s.pageInfo}>
          {t('Page')} {currentPage} {t('of')} {totalPages}
        </Text>

        <TouchableOpacity
          style={[s.pageBtn, !pagination.hasNextPage && s.pageBtnDisabled]}
          onPress={loadNextPage}
          disabled={!pagination.hasNextPage}
          activeOpacity={0.85}
          accessibilityLabel={t('Next page')}
        >
          <Ionicons name="chevron-forward" size={16} color={!pagination.hasNextPage ? '#94a3b8' : PATIENT.primary} />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor={PATIENT.backgroundTint} />

      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation?.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t('Transactions History')}</Text>
        <TouchableOpacity
          style={s.downloadButton}
          onPress={downloadReport}
          disabled={downloadingReport}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('Download wallet report')}
        >
          {downloadingReport ? (
            <ActivityIndicator size="small" color={PATIENT.primary} />
          ) : (
            <Ionicons name="download-outline" size={21} color={PATIENT.primary} />
          )}
        </TouchableOpacity>
      </View>

      {loading && !hasLoaded ? (
        <View style={s.center}><ActivityIndicator size="large" color={PATIENT.primary} /></View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item, index) => String(item?._id || index)}
          renderItem={({ item }) => renderTransaction(item)}
          renderSectionHeader={({ section }) => (
            <View style={s.dateHeader}>
              <MaterialCommunityIcons name="circle" size={6} color={PATIENT.primary} style={{ marginRight: 8 }} />
              <Text style={s.dateHeaderText}>{section.month}</Text>
            </View>
          )}
          // Elements, not components: a new function here each render would
          // remount the header and drop the search field's focus.
          ListHeaderComponent={renderHeader()}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            loading ? null : error ? (
              <View style={s.empty}>
                <Ionicons name="cloud-offline-outline" size={38} color="#cbd5e1" />
                <Text style={s.emptyText}>{error}</Text>
                <TouchableOpacity style={s.retryBtn} onPress={() => fetchWallet({ page: 1 })} activeOpacity={0.85}>
                  <Text style={s.retryText}>{t('Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={s.empty}>
                <Ionicons name="receipt-outline" size={38} color="#cbd5e1" />
                <Text style={s.emptyText}>{t('No transactions found.')}</Text>
              </View>
            )
          }
          ListFooterComponent={renderFooter()}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refreshWallet}
              colors={[PATIENT.primary]}
              tintColor={PATIENT.primary}
            />
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.listContent}
        />
      )}
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: PATIENT.backgroundTint },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#ffffff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  downloadButton: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF8EF', borderWidth: 1, borderColor: '#CDEBD8' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingBottom: 30 },

  totalCard: { marginHorizontal: 16, marginVertical: 16, borderRadius: 16, overflow: 'hidden' },
  totalGradient: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 18, gap: 12 },
  totalContent: { flex: 1 },
  totalLabel: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginBottom: 6 },
  totalAmount: { fontSize: 32, fontWeight: '900', color: '#ffffff', marginBottom: 8 },
  savingsRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  savingsText: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },

  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 12, marginBottom: 16, paddingHorizontal: 12, height: 44, backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  searchInput: { flex: 1, fontSize: 14, fontWeight: '500', color: '#0f172a', padding: 0 },

  filterChips: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginBottom: 16, paddingBottom: 4 },
  filterChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, backgroundColor: '#ffffff', borderRadius: 20, borderWidth: 1, borderColor: '#e2e8f0' },
  filterChipActive: { backgroundColor: PATIENT.primary, borderColor: PATIENT.primary },
  filterChipText: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  filterChipTextActive: { color: '#ffffff' },
  paginationSummary: { marginHorizontal: 16, marginBottom: 4, fontSize: 12, fontWeight: '600', color: '#64748b' },

  dateHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginVertical: 12, marginTop: 16 },
  dateHeaderText: { fontSize: 12, fontWeight: '800', color: PATIENT.primary, letterSpacing: 0.3 },

  transactionItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: '#ffffff' },
  transactionLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  transactionIcon: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  avatarPhoto: { width: 44, height: 44, borderRadius: 22 },
  transactionDetails: { flex: 1 },
  transactionName: { fontSize: 14, fontWeight: '700', color: '#0f172a', marginBottom: 3 },
  transactionSubtitle: { fontSize: 11, fontWeight: '500', color: '#94a3b8' },

  transactionRight: { alignItems: 'flex-end', gap: 6 },
  transactionAmount: { fontSize: 14, fontWeight: '800', color: '#ef4444' },
  amountGreen: { color: '#10b981' },
  amountMuted: { color: '#94a3b8' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  statusText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.2 },

  empty: { alignItems: 'center', paddingVertical: 60, gap: 12 },
  emptyText: { fontSize: 14, color: '#94a3b8', fontWeight: '500' },
  retryBtn: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 999, backgroundColor: PATIENT.primary },
  retryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  filterLoader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8 },
  footerLoader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 18 },
  footerText: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  paginationFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginTop: 18, marginBottom: 30, gap: 10 },
  pageBtn: { width: 44, height: 38, borderRadius: 19, borderWidth: 1, borderColor: '#CDEBD8', backgroundColor: '#EAF8EF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  pageBtnDisabled: { backgroundColor: '#f8fafc', borderColor: '#e2e8f0' },
  pageInfo: { flex: 1, textAlign: 'center', color: '#64748b', fontSize: 12, fontWeight: '700' },
});

export default TransactionsHistory;
