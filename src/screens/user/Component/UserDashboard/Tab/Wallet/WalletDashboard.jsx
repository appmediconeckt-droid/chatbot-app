import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  StatusBar,
  Animated,
  NativeModules,
  TurboModuleRegistry,
  findNodeHandle,
} from 'react-native';
import TextInput from '../../../../../../components/TranslatedTextInput';
import Text from '../../../../../../components/TranslatedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import useLanguageRender from '../../../../../../hooks/useLanguageRender';
import useKeyboardAwareScroll from '../../../../../../hooks/useKeyboardAwareScroll';
import TranslatedMessageBubble from '../../../../../../components/TranslatedMessageBubble';
import RazorpayCheckout from 'react-native-razorpay';
import axiosInstance from '../../../../../../axiosConfig';
import PATIENT, {
  PATIENT_GRADIENT,
  TRANSPARENT_GRADIENT,
  GRADIENT_DIRECTION,
} from '../../../../../../theme/palette';

import PatientGradientButton from '../../../../../../components/common/PatientGradientButton';
import displayLocale from '../../../../../../utils/displayLocale';
import usePullToRefresh from '../../../../../../hooks/usePullToRefresh';
import {
  loadUnverifiedTopups,
  reconcileUnverifiedTopups,
  rememberUnverifiedTopup,
  withoutAbandonedTopups,
} from '../../../../../../utils/walletTopupStatus';

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];
const HISTORY_PAGE_SIZE = 5;

// Razorpay's theme takes one flat colour, but the wallet card is a gradient
// (#006B2C -> #01CE54). Its midpoint reads as the same brand green on the
// checkout header; the gradient's dark start alone looked muddy there.
const CHECKOUT_THEME = '#009C40';

const WalletSkeleton = () => {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 850, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 850, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] });
  return (
    <View style={walletSkel.wrap}>
      <Animated.View style={[walletSkel.headerTitle, { opacity }]} />
      <Animated.View style={[walletSkel.headerSub, { opacity }]} />
      <Animated.View style={[walletSkel.balanceCard, { opacity }]} />
      <View style={walletSkel.statsRow}>
        <Animated.View style={[walletSkel.statBox, { opacity }]} />
        <Animated.View style={[walletSkel.statBox, { opacity }]} />
        <Animated.View style={[walletSkel.statBox, { opacity }]} />
      </View>
      <View style={walletSkel.tabs}>
        <Animated.View style={[walletSkel.tabPill, { opacity }]} />
        <Animated.View style={[walletSkel.tabPill, { opacity }]} />
      </View>
      <Animated.View style={[walletSkel.bigCard, { opacity }]} />
    </View>
  );
};

const WalletDashboard = ({ userData = {}, navigation, initialTab = 'add-money' }) => {
  const { t } = useLanguageRender();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [activeTab, setActiveTab] = useState('add-money');
  const [historyPage, setHistoryPage] = useState(1);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [refundRequests, setRefundRequests] = useState([]);
  const [bankDetails, setBankDetails] = useState({
    accountName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    bankName: '',
  });
  // Signup-style keyboard handling: the page scrolls above the keyboard (the
  // window doesn't resize, edge-to-edge) and the focused field is scrolled
  // into view. The amount field brings "Confirm and Add" into view with it.
  const payBtnRef = useRef(null);
  const {
    scrollRef: kbScrollRef,
    frameInset: kbInset,
    scrollFocusedInputIntoView: kbFocus,
    handleKeyboardAwareScroll: kbOnScroll,
    handleKeyboardAwareScrollLayout: kbOnLayout,
  } = useKeyboardAwareScroll({ frameIsScroll: true });

  useEffect(() => {
    fetchWalletData();
  }, []);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setHistoryPage(1);
  }, [transactions.length]);

  // `silent` (pull-to-refresh) reloads without swapping the page for the skeleton.
  const fetchWalletData = async (silent) => {
    if (silent !== true) setFetching(true);
    try {
      await reconcileUnverifiedTopups();
      const [response, unverifiedTopups] = await Promise.all([
        axiosInstance.get('/api/wallet/data'),
        loadUnverifiedTopups(),
      ]);
      setBalance(Number(response?.data?.balance || 0));
      // Top-ups the user backed out of stay "pending" on the server; they
      // never happened, so they are left out of the history.
      setTransactions(withoutAbandonedTopups(response?.data?.transactions, unverifiedTopups));
      setRefundRequests(
        Array.isArray(response?.data?.refundRequests)
          ? response.data.refundRequests
          : Array.isArray(response?.data?.refunds)
            ? response.data.refunds
            : [],
      );
    } catch (error) {
      console.error('Error fetching wallet data:', error);
      Alert.alert('Wallet', t('wallet:walletFailedToLoad'));
    } finally {
      setFetching(false);
    }
  };

  const handlePayment = async () => {
    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount <= 0) {
      Alert.alert(t('wallet:invalidAmount'), t('wallet:pleaseEnterValidAmount'));
      return;
    }

    setLoading(true);
    const checkoutStartedAt = Date.now();
    try {
      // Create order on backend
      console.log('[wallet] creating order, amount=', numericAmount);
      const { data: orderData } = await axiosInstance.post('/api/wallet/create-order', {
        amount: numericAmount,
      });
      console.log('[wallet] order response:', JSON.stringify(orderData));

      // Mirror the web checks: an incomplete order can't open checkout.
      if (!orderData?.order_id || !orderData?.key_id || !orderData?.amount) {
        throw new Error('Payment order response is incomplete');
      }

      // RazorpayCheckout.open is a static JS method that ALWAYS exists, so
      // checking it tells us nothing. The real test is whether the NATIVE
      // module got compiled into this build — if it didn't, open() registers
      // listeners and then silently fails, leaving the button spinning forever.
      // Under the New Architecture the module is a TurboModule, so ask the
      // TurboModuleRegistry first; NativeModules alone can read as null there.
      const nativeRazorpay =
        TurboModuleRegistry.get('RNRazorpayCheckout') ||
        NativeModules.RNRazorpayCheckout;
      console.log('[wallet] native Razorpay module present?', !!nativeRazorpay);
      if (!nativeRazorpay) {
        Alert.alert(
          'Payment not available in this build',
          'Razorpay is installed but its native module is not compiled into the app yet.\n\n' +
            'Run this once to fix it:\n\nnpx react-native run-android\n\n' +
            '(A JS/Metro reload is not enough — a native rebuild is required.)',
        );
        setLoading(false);
        return;
      }

      // Razorpay rejects/hangs on empty prefill strings — only send real values.
      const prefill = {};
      if (userData?.email) prefill.email = String(userData.email);
      if (userData?.phone || userData?.phoneNumber) {
        prefill.contact = String(userData.phone || userData.phoneNumber);
      }
      if (userData?.name || userData?.fullName) {
        prefill.name = String(userData.name || userData.fullName);
      }

      const options = {
        // The Razorpay SDK reads the publishable key from `key` — NOT `key_id`.
        // With the wrong name the native open() throws, gets swallowed, and no
        // success/error event is ever emitted, so the promise below never
        // settles and the button spins forever. Same field the web uses.
        key: orderData.key_id,
        amount: orderData.amount,
        currency: 'INR',
        order_id: orderData.order_id,
        // Was 'Humaeli Wallet' / 'Wallet Top-up' - the header repeated "wallet"
        // twice and read like a product name. Brand on top, purpose below.
        name: 'Humaeli',
        description: `Add ₹${numericAmount} to your wallet`,
        ...(Object.keys(prefill).length ? { prefill } : {}),
        theme: { color: CHECKOUT_THEME },
      };
      console.log('[wallet] opening Razorpay with options:', JSON.stringify(options));

      let settled = false;
      // Safety net: if the native checkout never settles, don't leave the
      // button spinning forever — clear it and refresh so state stays honest.
      const watchdog = setTimeout(() => {
        if (!settled) {
          console.warn('[wallet] Razorpay did not respond in time');
          setLoading(false);
          fetchWalletData();
        }
      }, 120000);

      try {
        const data = await RazorpayCheckout.open(options);
        settled = true;
        clearTimeout(watchdog);
        console.log('[wallet] payment success:', JSON.stringify(data));
        await verifyPayment(
          orderData?.order_id,
          data?.razorpay_payment_id,
          data?.razorpay_signature,
          { amount: numericAmount, startedAt: checkoutStartedAt },
        );
      } catch (err) {
        settled = true;
        clearTimeout(watchdog);
        // Razorpay returns code 0 / "Payment Cancelled" when the user backs out.
        const cancelled =
          err?.code === 0 ||
          /cancel/i.test(String(err?.description || err?.message || ''));
        console.error('[wallet] Razorpay Error:', JSON.stringify(err), err?.message);
        Alert.alert(
          cancelled ? t('wallet:paymentCancelled') : t('wallet:paymentFailed'),
          cancelled
            ? 'You cancelled the payment. No money was deducted.'
            : err?.description || err?.message || 'Payment could not be completed.',
        );
        setLoading(false);
        // The order stays "pending" server-side on cancel; fetchWalletData
        // leaves such unpaid top-ups out of the history.
        fetchWalletData();
      }
    } catch (error) {
      console.error(
        '[wallet] init failed:',
        error?.response?.status,
        JSON.stringify(error?.response?.data),
        error?.message,
      );
      Alert.alert(
        t('wallet:paymentError'),
        error?.response?.data?.message || error?.message || t('wallet:couldNotInitiatePayment')
      );
      setLoading(false);
    }
  };

  const verifyPayment = async (orderId, paymentId, signature, checkout = {}) => {
    // Razorpay took the payment but we could not confirm it. Keep this order's
    // pending record visible so the user can see it and follow up.
    const keepVisible = async () => {
      await rememberUnverifiedTopup({
        orderId,
        paymentId,
        amount: checkout.amount,
        startedAt: checkout.startedAt,
      });
      await fetchWalletData();
    };
    try {
      const verifyRes = await axiosInstance.post('/api/wallet/verify-payment', {
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

      if (verifyRes?.data?.success) {
        Alert.alert(t('wallet:success'), t('wallet:fundsAddedSuccessfully'));
        setAmount('');
        await fetchWalletData();
      } else {
        Alert.alert(t('wallet:paymentFailed'), t('wallet:verificationFailed'));
        await keepVisible();
      }
    } catch (error) {
      console.error('Payment verification failed:', error);
      await keepVisible();
      Alert.alert(t('wallet:verificationError'), error?.response?.data?.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const updateBankDetail = (key, value) => {
    setBankDetails((current) => ({ ...current, [key]: value }));
  };

  const submitRefundRequest = async () => {
    const requestedAmount = Number(refundAmount);
    const accountNumber = bankDetails.accountNumber.trim();
    const ifsc = bankDetails.ifsc.trim().toUpperCase();

    if (!requestedAmount || requestedAmount <= 0) {
      Alert.alert('Invalid amount', 'Enter a valid refund amount.');
      return;
    }
    if (requestedAmount > balance) {
      Alert.alert('Insufficient balance', `You can request up to ${formatCurrency(balance)}.`);
      return;
    }
    if (
      !bankDetails.accountName.trim() ||
      !accountNumber ||
      !bankDetails.confirmAccountNumber.trim() ||
      !ifsc ||
      !bankDetails.bankName.trim()
    ) {
      Alert.alert('Bank details required', 'Please complete all bank account fields.');
      return;
    }
    if (accountNumber !== bankDetails.confirmAccountNumber.trim()) {
      Alert.alert('Account number mismatch', 'Account number and confirmation do not match.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      Alert.alert('Invalid IFSC', 'Enter a valid 11-character IFSC code.');
      return;
    }

    Alert.alert(
      'Confirm refund request',
      `${formatCurrency(requestedAmount)} will be requested for transfer to the bank account ending in ${accountNumber.slice(-4)}. Processing may take up to 48 hours.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit request',
          onPress: async () => {
            setRefundSubmitting(true);
            try {
              const { data } = await axiosInstance.post('/api/wallet/refund-request', {
                amount: requestedAmount,
                accountName: bankDetails.accountName.trim(),
                accountNumber,
                ifsc,
                bankName: bankDetails.bankName.trim(),
              });
              if (data?.success === false) {
                throw new Error(data?.message || 'Refund request could not be submitted.');
              }
              setRefundAmount('');
              setBankDetails({
                accountName: '',
                accountNumber: '',
                confirmAccountNumber: '',
                ifsc: '',
                bankName: '',
              });
              await fetchWalletData();
              Alert.alert(
                'Request submitted',
                data?.message || 'Your refund request was sent to the admin. The transfer will be processed within 48 hours.',
              );
            } catch (error) {
              Alert.alert(
                'Request failed',
                error?.response?.data?.message || error?.message || 'Please try again later.',
              );
            } finally {
              setRefundSubmitting(false);
            }
          },
        },
      ],
    );
  };

  const formatCurrency = (value) =>
    `Rs ${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const formatDate = (dateString) => {
    if (!dateString) return '--';
    const date = new Date(dateString);
    return date.toLocaleDateString(displayLocale('en-IN'), { day: '2-digit', month: 'short' });
  };

  const stats = useMemo(() => {
    // Only settled transactions move money. Backing out of Razorpay leaves the
    // top-up order "pending" server-side; it must not count as a credit.
    const settled = transactions.filter((tx) => tx?.status === 'completed');
    const completed = settled.length;
    const creditTotal = settled
      .filter((tx) => tx?.type === 'credit' || tx?.type === 'refund')
      .reduce((sum, tx) => sum + Number(tx?.amount || 0), 0);
    const debitTotal = settled
      .filter((tx) => tx?.type === 'debit')
      .reduce((sum, tx) => sum + Number(tx?.amount || 0), 0);
    return {
      completed,
      creditTotal,
      debitTotal,
    };
  }, [transactions]);

  const historyTotalPages = useMemo(
    () => Math.max(1, Math.ceil(transactions.length / HISTORY_PAGE_SIZE)),
    [transactions.length],
  );
  const historyStartIndex = (historyPage - 1) * HISTORY_PAGE_SIZE;
  const visibleTransactions = useMemo(
    () => transactions.slice(historyStartIndex, historyStartIndex + HISTORY_PAGE_SIZE),
    [historyStartIndex, transactions],
  );

  const changeHistoryPage = (nextPage) => {
    setHistoryPage(Math.min(historyTotalPages, Math.max(1, nextPage)));
  };

  const getStatusColor = (status) => {
    if (status === 'completed') return '#059669';
    if (status === 'pending') return '#d97706';
    return '#dc2626';
  };

  const renderBalanceCard = () => (
    <LinearGradient
      colors={['#006B2C', '#01CE54']}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      style={styles.balanceCard}
    >
      <View style={styles.cardGlowOne} />
      <View style={styles.cardGlowTwo} />

      <View style={styles.cardHeader}>
        <View style={styles.cardBrandIcon}>
          <MaterialIcons name="account-balance-wallet" size={17} color="#ffffff" />
        </View>
        <Text style={styles.cardBrandName}>{t('wallet:humaeliWallet', 'Humaeli Wallet')}</Text>
      </View>

      <TranslatedMessageBubble text={t('wallet:availableBalance')} style={styles.balanceLabel} />
      <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit>
        {formatCurrency(balance)}
      </Text>

      <View style={styles.cardFooter}>
        <MaterialIcons name="lock-outline" size={14} color="rgba(255,255,255,0.85)" />
        <Text style={styles.cardFooterText}>
          {t('wallet:securedByRazorpay', 'Payments secured by Razorpay')}
        </Text>
      </View>

    </LinearGradient>
  );

  const renderStats = () => (
    <View style={styles.statsGrid}>
      <View style={styles.statCard}>
        {/* One line each, shrinking to fit: with a large system font on a
            360dp phone, "COMPLETED" and "Rs 7,000.00" split mid-word. */}
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t('wallet:credits')}</Text>
        <Text style={[styles.statValue, { color: PATIENT.primary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatCurrency(stats.creditTotal)}</Text>
      </View>
      <View style={styles.statCard}>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t('wallet:spent')}</Text>
        <Text style={[styles.statValue, { color: '#B91C1C' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatCurrency(stats.debitTotal)}</Text>
      </View>
      <View style={styles.statCard}>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t('wallet:completed')}</Text>
        <Text style={[styles.statValue, { color: PATIENT.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{stats.completed}</Text>
      </View>
    </View>
  );

  const renderAddMoney = () => (
    <View style={styles.cardSection}>
      <Text style={styles.sectionTitle}>{t('wallet:addMoney')}</Text>
      <Text style={styles.sectionSubtitle}>{t('wallet:fastSecureWalletTopup')}</Text>

      <View style={styles.inputBox}>
        <Text style={styles.currencyPrefix}>Rs</Text>
        <TextInput
          style={styles.amountInput}
          placeholder="0.00"
          placeholderTextColor="#9ca3af"
          keyboardType="numeric"
          value={amount}
          onChangeText={setAmount}
          onFocus={() => {
            // Target the pay button, not the field, so both stay visible.
            const handle = findNodeHandle(payBtnRef.current);
            if (handle) kbFocus({ target: handle });
          }}
        />
      </View>

      <View style={styles.quickWrap}>
        {QUICK_AMOUNTS.map((qa) => {
          const isActive = String(qa) === String(amount);
          return (
            <TouchableOpacity
              key={qa}
              style={[styles.quickBtn, isActive && styles.quickBtnActive]}
              onPress={() => setAmount(String(qa))}
              activeOpacity={0.85}
            >
              <Text style={[styles.quickBtnText, isActive && styles.quickBtnTextActive]}>₹{qa}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.razorpayNote}>
        <MaterialIcons name="verified-user" size={18} color={PATIENT.primary} />
        <Text style={styles.razorpayNoteText}>
          {t('wallet:chooseInRazorpay', 'Choose UPI, card or net banking securely in Razorpay')}
        </Text>
      </View>

      <View ref={payBtnRef} collapsable={false}>
        <PatientGradientButton
          style={[styles.payBtn, loading && styles.payBtnDisabled]}
          onPress={handlePayment}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.payBtnText}>
              {amount
                ? `${t('wallet:confirmAndAdd', 'Confirm and Add')} ₹${amount}`
                : t('wallet:confirmAndAddFunds')}
            </Text>
          )}
        </PatientGradientButton>
      </View>
    </View>
  );

  const renderTransactions = () => (
    <View style={styles.cardSection}>
      <View style={styles.transactionsHeader}>
        <Text style={styles.sectionTitle}>{t('wallet:transactionHistory')}</Text>
        <TouchableOpacity
          onPress={() => navigation?.navigate?.('TransactionsHistory') || fetchWalletData()}
        >
          <Text style={styles.linkBtn}>
            {navigation?.navigate ? t('wallet:viewHistory') : t('wallet:refresh')}
          </Text>
        </TouchableOpacity>
      </View>

      {transactions.length ? (
        visibleTransactions.map((tx) => {
          const isCredit = tx?.type === 'credit' || tx?.type === 'refund';
          const displayStatus = String(tx?.status || 'pending').toLowerCase();
          const statusColor = getStatusColor(displayStatus);
          // A pending or failed transaction has not moved any money, so it is
          // shown muted with no +/- sign instead of as a green credit.
          const isSettled = tx?.status === 'completed';
          return (
            <View key={String(tx?._id)} style={styles.txItem}>
              <View style={[styles.txIconWrap, { backgroundColor: !isSettled ? '#f1f5f9' : isCredit ? '#dcfce7' : '#fee2e2' }]}>
                <MaterialIcons
                  name={!isSettled ? 'schedule' : isCredit ? 'south-west' : 'north-east'}
                  size={18}
                  color={!isSettled ? '#64748b' : isCredit ? '#15803d' : '#b91c1c'}
                />
              </View>

              <View style={styles.txTextWrap}>
                <Text numberOfLines={1} style={styles.txTitle}>
                  {tx?.description || 'Transaction'}
                </Text>
                <Text style={styles.txMeta}>{tx?.razorpayPaymentId || 'ID Pending'}</Text>
              </View>

              <View style={styles.txRight}>
                <Text style={[styles.txAmount, { color: !isSettled ? '#94a3b8' : isCredit ? '#15803d' : '#0f172a' }]}>
                  {!isSettled ? '' : isCredit ? '+' : '-'}{formatCurrency(tx?.amount)}
                </Text>
                <View style={[styles.txBadge, { backgroundColor: `${statusColor}20` }]}>
                  <Text style={[styles.txBadgeText, { color: statusColor }]}>{displayStatus.toUpperCase()}</Text>
                </View>
                <Text style={styles.txDate}>{formatDate(tx?.createdAt)}</Text>
              </View>
            </View>
          );
        })
      ) : (
        <Text style={styles.emptyHint}>{t('wallet:noTransactionsFound')}</Text>
      )}

      {transactions.length > HISTORY_PAGE_SIZE && (
        <View style={styles.historyPager}>
          <TouchableOpacity
            style={[styles.historyPagerBtn, historyPage === 1 && styles.historyPagerBtnDisabled]}
            onPress={() => changeHistoryPage(historyPage - 1)}
            disabled={historyPage === 1}
            activeOpacity={0.85}
            accessibilityLabel={t('Previous page')}
          >
            <MaterialIcons name="chevron-left" size={18} color={historyPage === 1 ? '#94a3b8' : PATIENT.primary} />
          </TouchableOpacity>

          <Text style={styles.historyPagerInfo}>
            {t('Page')} {historyPage} {t('of')} {historyTotalPages}
          </Text>

          <TouchableOpacity
            style={[styles.historyPagerBtn, historyPage === historyTotalPages && styles.historyPagerBtnDisabled]}
            onPress={() => changeHistoryPage(historyPage + 1)}
            disabled={historyPage === historyTotalPages}
            activeOpacity={0.85}
            accessibilityLabel={t('Next page')}
          >
            <MaterialIcons name="chevron-right" size={18} color={historyPage === historyTotalPages ? '#94a3b8' : PATIENT.primary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const renderRefundRequest = () => {
    const activeRequest = refundRequests.find((item) =>
      ['pending', 'approved', 'processing'].includes(String(item?.status || '').toLowerCase()),
    );

    return (
      <View style={styles.cardSection}>
        <Text style={styles.sectionTitle}>Request wallet refund</Text>
        <Text style={styles.sectionSubtitle}>
          Send unused wallet funds to your bank account. Admin review and transfer may take up to 48 hours.
        </Text>

        {activeRequest && (
          <View style={styles.refundStatusCard}>
            <MaterialIcons name="schedule" size={20} color="#B45309" />
            <View style={styles.refundStatusText}>
              <Text style={styles.refundStatusTitle}>
                Refund {String(activeRequest.status || 'pending').toUpperCase()}
              </Text>
              <Text style={styles.refundStatusMeta}>
                {formatCurrency(activeRequest.amount)} · Submitted {formatDate(activeRequest.createdAt)}
              </Text>
            </View>
          </View>
        )}

        <Text style={styles.formLabel}>Refund amount</Text>
        <View style={styles.inputBox}>
          <Text style={styles.currencyPrefix}>Rs</Text>
          <TextInput
            style={styles.amountInput}
            value={refundAmount}
            onChangeText={setRefundAmount}
            keyboardType="numeric"
            placeholder="0.00"
            placeholderTextColor="#9ca3af"
          />
        </View>
        <Text style={styles.availableHint}>Available: {formatCurrency(balance)}</Text>

        <Text style={styles.bankHeading}>Bank account details</Text>
        <Text style={styles.bankPrivacy}>Details are used only for this bank transfer.</Text>
        {[
          ['accountName', 'Account holder name', 'default'],
          ['accountNumber', 'Account number', 'number-pad'],
          ['confirmAccountNumber', 'Confirm account number', 'number-pad'],
          ['ifsc', 'IFSC code', 'default'],
          ['bankName', 'Bank name', 'default'],
        ].map(([key, placeholder, keyboardType]) => (
          <TextInput
            key={key}
            style={styles.refundInput}
            value={bankDetails[key]}
            onChangeText={(value) => updateBankDetail(key, key === 'ifsc' ? value.toUpperCase() : value)}
            placeholder={placeholder}
            placeholderTextColor="#94A3B8"
            keyboardType={keyboardType}
            autoCapitalize={key === 'ifsc' ? 'characters' : 'words'}
            secureTextEntry={key === 'accountNumber'}
            maxLength={key === 'ifsc' ? 11 : undefined}
          />
        ))}

        <View style={styles.refundInfo}>
          <MaterialIcons name="info-outline" size={18} color={PATIENT.primary} />
          <Text style={styles.refundInfoText}>
            Once submitted, the request goes to the admin for verification. Approved refunds are transferred within 48 hours.
          </Text>
        </View>

        <PatientGradientButton
          style={[styles.payBtn, (refundSubmitting || balance <= 0 || Boolean(activeRequest)) && styles.payBtnDisabled]}
          onPress={submitRefundRequest}
          disabled={refundSubmitting || balance <= 0 || Boolean(activeRequest)}
        >
          {refundSubmitting ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.payBtnText}>
              {activeRequest ? 'Request already in review' : 'Submit refund request'}
            </Text>
          )}
        </PatientGradientButton>
      </View>
    );
  };

  const { refreshControl } = usePullToRefresh(() => fetchWalletData(true), { color: PATIENT.primary });

  if (fetching) {
    return (
      <View style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#F9F9FF" />
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <WalletSkeleton />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F9F9FF" />
      <ScrollView
        ref={kbScrollRef}
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: kbInset > 0 ? kbInset + 24 : Math.max(120, insets.bottom + 96) },
        ]}
        onScroll={kbOnScroll}
        onLayout={kbOnLayout}
        onFocusCapture={kbFocus}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces
        refreshControl={refreshControl}
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{t('wallet:walletOverview')}</Text>
          <Text style={styles.headerSubtitle}>{t('wallet:professionalPaymentDashboard')}</Text>
        </View>

        {renderBalanceCard()}
        {renderStats()}

        {/* Both tabs render the same tree with the same metrics - only the
            gradient stops and text colour change - so switching can't resize
            them. Gradient matches the balance card above. */}
        <View style={styles.tabs}>
          <TouchableOpacity
            style={styles.tabBtnWrap}
            onPress={() => setActiveTab('add-money')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={activeTab === 'add-money' ? PATIENT_GRADIENT : TRANSPARENT_GRADIENT}
              {...GRADIENT_DIRECTION}
              style={styles.tabBtn}
            >
              <TranslatedMessageBubble
                text={t('wallet:addMoney')}
                style={[styles.tabBtnText, activeTab === 'add-money' && styles.tabBtnTextActive]}
                numberOfLines={1}
              />
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.tabBtnWrap}
            onPress={() => setActiveTab('transactions')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={activeTab === 'transactions' ? PATIENT_GRADIENT : TRANSPARENT_GRADIENT}
              {...GRADIENT_DIRECTION}
              style={styles.tabBtn}
            >
              <Text
                style={[styles.tabBtnText, activeTab === 'transactions' && styles.tabBtnTextActive]}
                // "Transaction History" is too long for a third of a small
                // (360dp) phone: wrap to two lines instead of "Transaction…".
                // (No adjustsFontSizeToFit: on Android it breaks two-line text
                // and hid "History" even on a wide tablet.)
                numberOfLines={2}
                maxFontSizeMultiplier={1}
              >
                {t('wallet:transactionHistory')}
              </Text>
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.tabBtnWrap}
            onPress={() => setActiveTab('refund')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={activeTab === 'refund' ? PATIENT_GRADIENT : TRANSPARENT_GRADIENT}
              {...GRADIENT_DIRECTION}
              style={styles.tabBtn}
            >
              <Text style={[styles.tabBtnText, activeTab === 'refund' && styles.tabBtnTextActive]} numberOfLines={1} maxFontSizeMultiplier={1}>
                Refund
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>

        {activeTab === 'add-money'
          ? renderAddMoney()
          : activeTab === 'transactions'
            ? renderTransactions()
            : renderRefundRequest()}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    backgroundColor: PATIENT.backgroundTint,
  },
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: PATIENT.backgroundTint,
  },
  content: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 8,
    flexGrow: 1,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#334155',
    fontSize: 14,
    fontWeight: '600',
  },
  header: {
    marginTop: 0,
    marginBottom: 18,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: PATIENT.text,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    marginTop: 4,
    color: PATIENT.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  balanceCard: {
    borderRadius: 22,
    padding: 20,
    marginBottom: 16,
    overflow: 'hidden',
    shadowColor: PATIENT.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 8,
  },
  cardBrandIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBrandName: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  cardGlowOne: {
    position: 'absolute',
    right: -50,
    top: -30,
    width: 170,
    height: 170,
    borderRadius: 90,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  cardGlowTwo: {
    position: 'absolute',
    left: -55,
    bottom: -70,
    width: 170,
    height: 170,
    borderRadius: 90,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  chip: {
    width: 40,
    height: 28,
    borderRadius: 7,
    backgroundColor: 'rgba(250,204,21,0.45)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipDot: {
    width: 2,
    height: 12,
    backgroundColor: 'rgba(0,0,0,0.2)',
    marginHorizontal: 1,
  },
  cardBrandWrap: {
    alignItems: 'flex-end',
  },
  cardBrand: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 18,
  },
  cardTier: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 10,
    letterSpacing: 1.4,
    marginTop: 2,
    textTransform: 'uppercase',
  },
  balanceLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    marginBottom: 4,
    letterSpacing: 0.6,
  },
  balanceAmount: {
    color: '#fff',
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  cardFooter: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardFooterText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '500',
  },
  expiryLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 9,
    letterSpacing: 1,
  },
  expiryValue: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: PATIENT.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PATIENT.border,
  },
  statLabel: {
    color: PATIENT.textMuted,
    fontSize: 10.5,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '800',
  },
  cardSection: {
    backgroundColor: PATIENT.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PATIENT.border,
    padding: 16,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: PATIENT.text,
  },
  sectionSubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: PATIENT.textSecondary,
    marginBottom: 14,
  },
  emptyHint: {
    marginTop: 6,
    color: '#94a3b8',
    fontSize: 13,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  // Wrapper owns flex + clips the gradient to the pill radius.
  tabBtnWrap: {
    flex: 1,
    minWidth: 0,
    borderRadius: 9,
    overflow: 'hidden',
  },
  tabBtn: {
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tabBtnText: {
    color: '#64748b',
    fontWeight: '700',
    fontSize: 13,
    lineHeight: 16,
    textAlign: 'center',
    includeFontPadding: false,
  },
  tabBtnTextActive: {
    color: '#fff',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: PATIENT.chipBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 12,
    backgroundColor: PATIENT.backgroundTint,
  },
  currencyPrefix: {
    color: PATIENT.textSecondary,
    fontWeight: '700',
    fontSize: 18,
    marginRight: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: PATIENT.text,
    paddingVertical: 13,
  },
  quickWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  quickBtn: {
    flex: 1,
    minWidth: '22%',
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PATIENT.chipBorder,
    backgroundColor: PATIENT.surface,
  },
  quickBtnActive: {
    borderColor: PATIENT.primary,
    backgroundColor: '#E6F6EC',
  },
  quickBtnText: {
    color: PATIENT.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  quickBtnTextActive: {
    color: PATIENT.primary,
  },
  razorpayNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: 12,
    backgroundColor: '#EAF8EF',
    borderWidth: 1,
    borderColor: '#CDEBD8',
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 16,
  },
  razorpayNoteText: {
    flex: 1,
    color: '#315C42',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  payBtn: {
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  payBtnDisabled: {
    opacity: 0.7,
  },
  payBtnText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
  },
  transactionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  linkBtn: {
    color: PATIENT.primary,
    fontWeight: '700',
    fontSize: 13,
  },
  txItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingVertical: 12,
    gap: 10,
  },
  txIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  txTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  txTitle: {
    fontSize: 13,
    color: '#0f172a',
    fontWeight: '700',
  },
  txMeta: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  txRight: {
    alignItems: 'flex-end',
  },
  txAmount: {
    fontSize: 13,
    fontWeight: '800',
  },
  txBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 5,
  },
  txBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  txDate: {
    marginTop: 4,
    fontSize: 10,
    color: '#94a3b8',
  },
  historyPager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 12,
    marginTop: 2,
    gap: 8,
  },
  historyPagerBtn: {
    width: 40,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#CDEBD8',
    backgroundColor: '#EAF8EF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyPagerBtnDisabled: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  historyPagerInfo: {
    flex: 1,
    textAlign: 'center',
    color: '#64748b',
    fontSize: 12,
    fontWeight: '700',
  },
  formLabel: {
    color: PATIENT.text,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 7,
  },
  availableHint: {
    color: PATIENT.textSecondary,
    fontSize: 12,
    marginTop: -5,
    marginBottom: 18,
  },
  bankHeading: {
    color: PATIENT.text,
    fontSize: 14,
    fontWeight: '800',
  },
  bankPrivacy: {
    color: PATIENT.textSecondary,
    fontSize: 12,
    marginTop: 3,
    marginBottom: 10,
  },
  refundInput: {
    borderWidth: 1,
    borderColor: PATIENT.chipBorder,
    borderRadius: 12,
    backgroundColor: PATIENT.backgroundTint,
    color: PATIENT.text,
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  refundInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    borderRadius: 12,
    backgroundColor: '#EAF8EF',
    borderWidth: 1,
    borderColor: '#CDEBD8',
    padding: 12,
    marginVertical: 8,
    marginBottom: 16,
  },
  refundInfoText: {
    flex: 1,
    color: '#315C42',
    fontSize: 12,
    lineHeight: 17,
  },
  refundStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    padding: 12,
    marginBottom: 16,
  },
  refundStatusText: { flex: 1 },
  refundStatusTitle: { color: '#92400E', fontSize: 12, fontWeight: '800' },
  refundStatusMeta: { color: '#B45309', fontSize: 11, marginTop: 3 },
});

const walletSkel = StyleSheet.create({
  wrap: {
    width: '100%',
    paddingTop: 12,
  },
  headerTitle: {
    width: 180,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#dbe2ea',
    marginBottom: 10,
  },
  headerSub: {
    width: '70%',
    height: 12,
    borderRadius: 4,
    backgroundColor: '#e6ebf2',
    marginBottom: 18,
  },
  balanceCard: {
    width: '100%',
    height: 160,
    borderRadius: 24,
    backgroundColor: '#dbe2ea',
    marginBottom: 16,
  },
  statsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  statBox: {
    flex: 1,
    height: 84,
    borderRadius: 16,
    backgroundColor: '#dbe2ea',
  },
  tabs: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  tabPill: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    backgroundColor: '#dbe2ea',
  },
  bigCard: {
    width: '100%',
    height: 320,
    borderRadius: 20,
    backgroundColor: '#dbe2ea',
    marginBottom: 16,
  },
});

export default WalletDashboard;
