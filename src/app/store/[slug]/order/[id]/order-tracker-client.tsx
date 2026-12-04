'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { qrSvgMarkup } from '@/lib/qr-svg';
import { UpiAppButtons } from '@/components/payments/upi-app-buttons';
import {
  CheckCircle2,
  Clock,
  ChefHat,
  Bell,
  MessageCircle,
  Phone,
  UtensilsCrossed,
  ShoppingBag,
  Truck,
  MapPin,
  ArrowLeft,
  Volume2,
  Sparkles,
  Calendar,
  AlertCircle,
  QrCode,
  Smartphone,
  Check,
  Send,
} from 'lucide-react';
import { getBosText, detectRegionalDefaultLanguage, type BosLanguage } from '@/components/bos/i18n/bos-translations';

interface OrderItem {
  name: string;
  qty: number;
  price: number;
  amount?: number;
}

interface OrderData {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  customerName?: string | null;
  customerPhone?: string | null;
  deliveryType?: string | null;
  deliveryAddress?: string | null;
  deliveryDate?: string | null;
  notes?: string | null;
  total: number;
  createdAt: string;
  items: OrderItem[];
  businessName: string;
  businessPhone?: string;
  businessAddress?: string;
}

interface QueueData {
  ordersAhead: number;
  estimatedWaitMinutes?: number | null;
  counterNumber?: string;
}

interface OrderTrackerClientProps {
  trackingToken: string;
  slug: string;
  orderId: string;
  initialOrder: OrderData;
  initialQueue: QueueData;
  currencySymbol?: string;
  upiId?: string;
}

export function OrderTrackerClient({
  trackingToken,
  slug,
  orderId,
  initialOrder,
  initialQueue,
  currencySymbol = '₹',
  upiId = '',
}: OrderTrackerClientProps) {
  const [order, setOrder] = useState<OrderData>(initialOrder);
  const [queue, setQueue] = useState<QueueData>(initialQueue);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [hasPlayedChime, setHasPlayedChime] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [utrSuccess, setUtrSuccess] = useState(false);
  const previousStatusRef = useRef(initialOrder.status);

  // Language state: defaults to regional detection (Hindi for Hindi belt/India, English for Telugu/Tamil/Marathi or outside India), persists to customer localStorage
  const [language, setLanguage] = useState<BosLanguage>(() => {
    return detectRegionalDefaultLanguage(initialOrder.businessAddress || initialOrder.businessName, 'en');
  });

  const handleSetLanguage = (lang: BosLanguage) => {
    setLanguage(lang);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('store_language', lang);
      } catch {}
    }
  };

  const t = (key: string, fallbackEn?: string, fallbackHi?: string) =>
    getBosText(key, language, fallbackEn, fallbackHi);

  // Play pleasant acoustic chime using Web Audio API
  const playReadyChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      const playTone = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
        gain.gain.setValueAtTime(0.3, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + duration);
      };

      // 3-tone cheerful ascending chime: C5 (523), E5 (659), G5 (784)
      playTone(523.25, 0.0, 0.35);
      playTone(659.25, 0.18, 0.35);
      playTone(783.99, 0.36, 0.6);
    } catch {
      // Audio autoplay policy fallback
    }
  };

  // Request browser push/desktop notifications
  const requestNotificationPermission = async () => {
    if ('Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setNotificationsEnabled(true);
        new Notification(`Order #${order.orderNumber} updates active`, {
          body: `We'll alert you right here when your order is ready for pickup!`,
          icon: '/favicon.ico',
        });
      }
    }
  };

  // Poll order status every 3.5 seconds
  useEffect(() => {
    const pollStatus = async () => {
      try {
        const res = await fetch(`/api/public/store/order?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(trackingToken)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.order) {
          const newStatus = data.order.status;

          // If status transitioned to READY, trigger alert!
          if (
            newStatus === 'READY' &&
            previousStatusRef.current !== 'READY' &&
            !hasPlayedChime
          ) {
            playReadyChime();
            setHasPlayedChime(true);

            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification(`🎉 Order #${data.order.orderNumber} is READY!`, {
                body: `Please collect your food from ${data.queue?.counterNumber || 'Counter 1'}.`,
              });
            }
          }

          previousStatusRef.current = newStatus;
          setOrder(data.order);
          if (data.queue) setQueue(data.queue);
          setLastRefreshed(new Date());
        }
      } catch {
        // ignore network hiccups
      }
    };

    const interval = setInterval(pollStatus, 3500);
    return () => clearInterval(interval);
  }, [orderId, hasPlayedChime]);

  const isDineIn = order.deliveryType === 'dine_in' || !!order.deliveryAddress?.includes('Table #');
  const isTakeout = order.deliveryType === 'takeout';
  const isDelivery = order.deliveryType === 'delivery';

  // Compute active step index: 0=Received, 1=Preparing, 2=Ready, 3=Completed
  const getStepIndex = () => {
    switch (order.status) {
      case 'PENDING':
      case 'CONFIRMED':
        return 0;
      case 'PREPARING':
        return 1;
      case 'READY':
        return 2;
      case 'COMPLETED':
        return 3;
      default:
        return 0;
    }
  };

  const currentStep = getStepIndex();

  const upiUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(order.businessName)}&am=${order.total.toFixed(2)}&tn=${encodeURIComponent(`Order #${order.orderNumber}`)}&cu=INR`
    : '';

  // UPI QR generated fully on-device — the deep link never leaves the browser.
  const qrMarkup = upiUri ? (qrSvgMarkup(upiUri) ?? '') : '';

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!utrInput.trim() || submittingUtr) return;
    setSubmittingUtr(true);
    try {
      const res = await fetch('/api/public/store/order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          trackingToken,
          utrNumber: utrInput.trim(),
          paymentStatus: 'DETECTION_PENDING',
        }),
      });
      if (res.ok) {
        setUtrSuccess(true);
        setUtrInput('');
        setOrder((prev) => ({ ...prev, paymentStatus: 'DETECTION_PENDING', paymentMethod: 'UPI' }));
      }
    } catch (err) {
      console.error('Failed to submit UTR', err);
    } finally {
      setSubmittingUtr(false);
    }
  };

  const handleNotifyPaidUpi = async () => {
    try {
      const response=await fetch('/api/public/store/order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          trackingToken,
          paymentStatus: 'DETECTION_PENDING',
          paymentMethod: 'UPI',
        }),
      });
      if(response.ok)setOrder((prev) => ({ ...prev, paymentStatus: 'DETECTION_PENDING', paymentMethod: 'UPI' }));
    } catch {}
  };

  const handleOpenWhatsApp = () => {
    const cleanBizPhone = (order.businessPhone || '').replace(/\D/g, '');
    const msg = `Hi ${order.businessName}, checking on my order #${order.orderNumber}.`;
    const url = cleanBizPhone
      ? `https://wa.me/${cleanBizPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  return (
    <div className="min-h-screen bg-stone-100 flex justify-center text-stone-900 font-sans pb-16">
      <div className="w-full max-w-md bg-white min-h-screen shadow-md flex flex-col">
        {/* Header Bar */}
        <div className="bg-stone-900 text-white p-5 pt-7 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-36 h-36 bg-emerald-500/15 rounded-full blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between mb-4">
            <Link
              href={`/store/${slug}`}
              className="flex items-center gap-1.5 text-xs text-stone-300 hover:text-white bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('store.continueShopping', 'Back to Menu', 'दुकान पर वापस')}</span>
            </Link>

            <div className="flex items-center gap-2">
              {/* Language Switcher Pill */}
              <div className="flex items-center rounded-lg bg-white/10 p-0.5 border border-white/20">
                <button
                  type="button"
                  onClick={() => handleSetLanguage('en')}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                    language === 'en'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-300 hover:text-white'
                  }`}
                  title="English"
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => handleSetLanguage('hi')}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                    language === 'hi'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-300 hover:text-white'
                  }`}
                  title="हिंदी"
                >
                  हिंदी
                </button>
                <button
                  type="button"
                  onClick={() => handleSetLanguage('both')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                    language === 'both'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-300 hover:text-white'
                  }`}
                  title="Bilingual / दोनों"
                >
                  Both
                </button>
              </div>

              <span className="text-[10px] text-stone-400 font-mono hidden sm:flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Live
              </span>
            </div>
          </div>

          <div className="flex items-baseline justify-between">
            <div>
              <p className="text-stone-400 text-xs font-medium uppercase tracking-wider">
                {order.businessName}
              </p>
              <h1 className="text-2xl font-black tracking-tight text-white mt-0.5">
                Order #{order.orderNumber}
              </h1>
            </div>
            <div className="text-right">
              <span className="text-xs text-stone-400 block">{t('common.total', 'Total', 'कुल योग')}</span>
              <span className="text-lg font-black text-emerald-400">
                {currencySymbol}{order.total.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Content Container */}
        <div className="p-4 space-y-4 -mt-2 flex-1">
          {/* READY CELEBRATION HERO BANNER */}
          {order.status === 'READY' && (
            <div className="bg-gradient-to-br from-emerald-500 to-teal-700 text-white p-5 rounded-3xl shadow-lg relative overflow-hidden animate-in fade-in zoom-in-95 duration-300">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-white text-emerald-600 rounded-2xl flex items-center justify-center font-black shadow-md shrink-0 animate-bounce">
                  <Bell className="h-6 w-6" />
                </div>
                <div>
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-black uppercase tracking-wider mb-0.5">
                    <Sparkles className="h-3 w-3" /> {t('tracker.readyForCollection', 'Ready for Collection', 'प्राप्त करने के लिए तैयार')}
                  </div>
                  <h2 className="text-xl font-black">{t('tracker.orderReady', 'Your food is READY!', 'आपका सामान तैयार है!')}</h2>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-white/20 flex items-center justify-between text-xs">
                <div>
                  <span className="text-emerald-100 block text-[11px]">{t('tracker.pickupFrom', 'Pick up from:', 'यहाँ से प्राप्त करें:')}</span>
                  <span className="font-black text-sm">
                    {isDineIn ? (order.deliveryAddress || 'Your Table') : (queue.counterNumber || 'Counter 1')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={playReadyChime}
                  className="px-3 py-1.5 rounded-xl bg-white text-emerald-700 font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  {t('tracker.chime', 'Chime', 'घंटी')}
                </button>
              </div>
            </div>
          )}

          {/* VIRTUAL QUEUE CARD (For Roadside cart, Food stall, Cafe & Restaurants) */}
          {order.status !== 'READY' && order.status !== 'COMPLETED' && order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
            <div className="bg-amber-50 border border-amber-200/80 rounded-3xl p-5 shadow-xs">
              <div className="flex items-start justify-between">
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded-md">
                    🔥 {t('tracker.virtualQueue', 'Live Virtual Queue', 'लाइव कतार')}
                  </span>
                  <h3 className="text-2xl font-black text-amber-950 mt-1.5">
                    {queue.ordersAhead === 0 ? t('tracker.nextInLine', 'Next in Line!', 'अगला नंबर आपका है!') : `${queue.ordersAhead} ${t('tracker.ordersAhead', 'orders ahead', 'ऑर्डर आपसे आगे हैं')}`}
                  </h3>
                </div>
                {queue.estimatedWaitMinutes != null && <div className="text-right bg-white/80 backdrop-blur-xs px-3 py-2 rounded-2xl border border-amber-200/60">
                  <span className="text-[10px] text-amber-700 font-semibold block">{t('tracker.estWait', 'Est. Wait', 'अनुमानित समय')}</span>
                  <span className="text-base font-black text-amber-900 flex items-center gap-1 justify-end">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    ~{queue.estimatedWaitMinutes} min
                  </span>
                </div>}
              </div>

              <p className="text-xs text-amber-800/80 mt-2.5 leading-relaxed">
                {t('tracker.kitchenQueued', "Your order is queued in our kitchen. You don't need to stand in line — feel free to sit down, you can check its status here.", 'आपका ऑर्डर कतार में है। लाइन में खड़े रहने की आवश्यकता नहीं है — आप आराम से बैठें, यहाँ स्थिति देख सकते हैं।')}
              </p>

              {/* Notification opt-in button */}
              {typeof window !== 'undefined' && 'Notification' in window && !notificationsEnabled && (
                <button
                  type="button"
                  onClick={requestNotificationPermission}
                  className="mt-3 w-full bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition"
                >
                  <Bell className="h-3.5 w-3.5 text-amber-600" />
                  <span>{t('tracker.notifyMe', 'Notify Me When Ready (Sound & Alert)', 'तैयार होने पर मुझे सूचित करें (घंटी व सूचना)')}</span>
                </button>
              )}
            </div>
          )}

          {/* PAYMENT STATUS & DIRECT UPI CARD */}
          {order.paymentStatus === 'PAID' ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold">
                  <Check className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-emerald-950 uppercase tracking-wider">
                    {t('tracker.paymentVerified', 'Payment Verified', 'भुगतान सत्यापित')}
                  </h4>
                  <p className="text-[11px] text-emerald-700">
                    {t('tracker.paid', 'Paid', 'भुगतान किया')} {currencySymbol}{order.total.toFixed(2)} {t('tracker.via', 'via', 'माध्यम')} {order.paymentMethod || 'UPI'}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded-full">
                PAID ✓
              </span>
            </div>
          ) : order.paymentStatus === 'MATCHED' ? (
            <div className="bg-emerald-50 border border-emerald-300 rounded-3xl p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs animate-bounce">
                    ✓
                  </span>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-200/80 px-2 py-0.5 rounded-md">
                      {t('tracker.paymentAutoMatched', 'Payment Auto-Matched', 'भुगतान ऑटो-मैच हो गया')}
                    </span>
                    <h3 className="text-sm font-black text-stone-900 mt-0.5">
                      {t('tracker.amount', 'Amount', 'राशि')}: {currencySymbol}{order.total.toFixed(2)} {t('tracker.verified', 'Verified', 'सत्यापित')}
                    </h3>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-1 rounded-lg">
                  {t('tracker.confirming', 'Confirming...', 'पुष्टि हो रही है...')}
                </span>
              </div>
              <p className="text-xs text-emerald-900 font-medium bg-white/70 p-2.5 rounded-xl border border-emerald-200">
                🔔 {t('tracker.detectionDetected', 'Payment notification detected on vendor terminal. Final verification in progress.', 'दुकानदार के टर्मिनल पर पेमेंट संदेश प्राप्त हुआ। अंतिम सत्यापन जारी है।')}
              </p>
            </div>
          ) : order.paymentStatus === 'DETECTION_PENDING' ? (
            <div className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-3xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 bg-amber-200/80 px-2 py-0.5 rounded-md flex items-center gap-1.5 w-fit">
                    <span className="w-2 h-2 rounded-full bg-amber-600 animate-ping" />
                    {t('tracker.autoMatching', 'Auto-Matching Payment', 'पेमेंट मिलान हो रहा है')}
                  </span>
                  <h3 className="text-sm font-black text-stone-900 mt-1">
                    {t('tracker.amount', 'Amount', 'राशि')}: {currencySymbol}{order.total.toFixed(2)}
                  </h3>
                </div>
                <span className="text-[11px] text-amber-800 font-bold bg-amber-100/90 px-2 py-1 rounded-lg">
                  {t('tracker.listening', 'Listening ⚡', 'सक्रिय ⚡')}
                </span>
              </div>

              <div className="p-3 bg-white rounded-2xl border border-amber-200/80 space-y-2 text-xs">
                <p className="font-semibold text-stone-800">
                  {t('tracker.completePaymentPrompt', 'Please complete payment in your UPI app:', 'कृपया अपने UPI ऐप में भुगतान पूरा करें:')}
                </p>
                <p className="text-[11px] text-stone-500">
                  {t('tracker.autoMatchExplainer', "Once your payment goes through, the vendor's POS device auto-matches the notification and confirms your order.", 'पेमेंट होते ही दुकानदार की POS मशीन स्वचालित मिलान कर आपके ऑर्डर की पुष्टि करेगी।')}
                </p>
                {upiUri && upiId && (
                  <div className="mt-2">
                    <UpiAppButtons
                      upiId={upiId}
                      payeeName={order.businessName}
                      amount={order.total}
                      note={`Order #${order.orderNumber}`}
                      title={t('tracker.openUpiApp', 'Open UPI App to Pay', 'पेमेंट के लिए UPI ऐप चुनें')}
                      accent="#059669"
                      accentText="#ffffff"
                    />
                  </div>
                )}
              </div>

              {/* UTR Input in Detection Mode */}
              <div className="pt-1">
                <p className="text-[10px] font-bold text-stone-600 mb-1.5">
                  {t('tracker.haveUtr', 'Have UPI Ref / UTR number from receipt?', 'क्या आपके पास रसीद का UPI Ref / UTR नंबर है?')}
                </p>
                {utrSuccess ? (
                  <div className="p-2 bg-emerald-100/80 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span>{t('tracker.utrSubmittedAutoMatch', 'UTR submitted! Auto-matching against store device.', 'UTR दर्ज हो गया! दुकानदार के डिवाइस से मिलान किया जा रहा है।')}</span>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitUtr} className="flex gap-2">
                    <input
                      type="text"
                      placeholder={t('store.utrPlaceholder', '12-digit UTR (e.g. 428198765432)', '12 अंकों का UTR नंबर')}
                      value={utrInput}
                      onChange={(e) => setUtrInput(e.target.value)}
                      maxLength={16}
                      className="flex-1 px-3 py-1.5 text-xs font-mono rounded-xl bg-white border border-stone-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      disabled={!utrInput.trim() || submittingUtr}
                      className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-black disabled:opacity-50 text-white text-xs font-bold transition shrink-0"
                    >
                      {submittingUtr ? '...' : t('tracker.submit', 'Submit', 'जमा करें')}
                    </button>
                  </form>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-stone-200/90 rounded-3xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md">
                    {t('tracker.paymentPending', 'Payment Pending', 'भुगतान बाकी है')}
                  </span>
                  <h3 className="text-sm font-black text-stone-900 mt-1">
                    {t('tracker.amountDue', 'Amount Due', 'देय राशि')}: {currencySymbol}{order.total.toFixed(2)}
                  </h3>
                </div>
                <span className="text-xs text-stone-400 font-mono">
                  {order.paymentMethod === 'cash' ? t('store.payAtCounter', 'Pay at Counter', 'काउंटर पर भुगतान') : t('store.zeroFeeUpi', 'Direct UPI', 'सीधा UPI')}
                </span>
              </div>

              {upiId && (
                <div className="space-y-3 pt-1">
                  <a
                    href={upiUri}
                    onClick={handleNotifyPaidUpi}
                    className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition active:scale-98"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>{t('tracker.payWithAnyUpi', 'Pay with any UPI App', 'किसी भी UPI ऐप से भुगतान करें')} ({currencySymbol}{order.total.toFixed(2)})</span>
                  </a>

                  {qrMarkup && (
                    <div className="bg-stone-50 border border-stone-100 rounded-2xl p-3 flex flex-col items-center justify-center text-center">
                      <p className="text-[11px] text-stone-600 font-medium mb-2">
                        {t('tracker.orScanToPay', 'Or scan to pay directly to vendor', 'या सीधे दुकानदार को स्कैन करके भुगतान करें')} ({upiId})
                      </p>
                      {/* Safe to inline: markup is generated entirely by our local
                          encoder — no user-controlled attributes. */}
                      <div
                        className="w-36 h-36 rounded-xl border border-stone-200 shadow-xs bg-white"
                        dangerouslySetInnerHTML={{ __html: qrMarkup }}
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleNotifyPaidUpi}
                    className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold rounded-xl transition"
                  >
                    {t('tracker.iHavePaid', 'I have paid via UPI • Start Auto-Match', 'मैंने UPI से भुगतान कर दिया है • ऑटो-मैच शुरू करें')}
                  </button>
                </div>
              )}

              {/* UTR Submission Box */}
              <div className="pt-2 border-t border-stone-100">
                <p className="text-[11px] font-bold text-stone-800 mb-1">
                  {t('tracker.alreadyPaidPrompt', 'Already paid via UPI?', 'क्या पहले ही UPI से भुगतान कर दिया है?')}
                </p>
                <p className="text-[10px] text-stone-500 mb-2">
                  {t('tracker.enter12DigitUtr', 'Enter your 12-digit UPI Reference / UTR number for faster verification:', 'तेज़ सत्यापन के लिए 12 अंकों का UPI रेफरेंस / UTR नंबर दर्ज करें:')}
                </p>

                {utrSuccess ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>{t('tracker.utrSubmittedManual', 'UTR submitted! Stall owner will verify and mark paid.', 'UTR दर्ज हो गया! दुकानदार सत्यापित कर पेड मार्क करेंगे।')}</span>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitUtr} className="flex gap-2">
                    <input
                      type="text"
                      placeholder={t('store.utrPlaceholder', 'e.g. 428198765432', '12 अंकों का UTR नंबर')}
                      value={utrInput}
                      onChange={(e) => setUtrInput(e.target.value)}
                      maxLength={16}
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-stone-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      disabled={!utrInput.trim() || submittingUtr}
                      className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{submittingUtr ? t('tracker.saving', 'Saving...', 'सहेज रहे हैं...') : t('tracker.submit', 'Submit', 'जमा करें')}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* STATUS STEPPER */}
          <div className="bg-stone-50 border border-stone-200/80 rounded-3xl p-5">
            <h4 className="text-xs font-black uppercase tracking-wider text-stone-500 mb-4">
              {t('tracker.liveProgress', 'Live Progress', 'लाइव प्रगति')}
            </h4>

            <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-stone-200">
              {/* Step 1: Received */}
              <div className="relative">
                <div
                  className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    currentStep >= 0
                      ? 'bg-emerald-600 text-white ring-4 ring-emerald-100'
                      : 'bg-stone-200 text-stone-500'
                  }`}
                >
                  ✓
                </div>
                <div>
                  <h5 className="text-xs font-black text-stone-900">{t('tracker.stepReceived', 'Order Received', 'ऑर्डर प्राप्त हुआ')}</h5>
                  <p className="text-[11px] text-stone-500">
                    {t('tracker.stepReceivedDesc', 'Order confirmed and sent to kitchen printer/KDS.', 'ऑर्डर कन्फर्म हो गया और रसोई में भेज दिया गया है।')}
                  </p>
                </div>
              </div>

              {/* Step 2: Preparing */}
              <div className="relative">
                <div
                  className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    currentStep >= 1
                      ? 'bg-emerald-600 text-white ring-4 ring-emerald-100'
                      : currentStep === 0
                      ? 'bg-amber-500 text-white animate-pulse ring-4 ring-amber-100'
                      : 'bg-stone-200 text-stone-500'
                  }`}
                >
                  {currentStep >= 1 ? '✓' : '2'}
                </div>
                <div>
                  <h5 className="text-xs font-black text-stone-900 flex items-center gap-1.5">
                    {t('tracker.stepPreparing', 'Preparing Food', 'सामान तैयार हो रहा है')}
                    {currentStep === 1 && (
                      <span className="text-[10px] font-bold text-amber-600 bg-amber-100 px-1.5 py-0.2 rounded-md">
                        {t('tracker.inProgress', 'In Progress', 'प्रगति पर')}
                      </span>
                    )}
                  </h5>
                  <p className="text-[11px] text-stone-500">
                    {t('tracker.chefCrafting', 'Chef is crafting your items fresh on the grill/stove.', 'रसोईया आपके सामान को ताज़ा तैयार कर रहा है।')}
                  </p>
                </div>
              </div>

              {/* Step 3: Ready */}
              <div className="relative">
                <div
                  className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    currentStep >= 2
                      ? 'bg-emerald-600 text-white ring-4 ring-emerald-100 animate-bounce'
                      : 'bg-stone-200 text-stone-500'
                  }`}
                >
                  {currentStep >= 2 ? '✓' : '3'}
                </div>
                <div>
                  <h5 className="text-xs font-black text-stone-900">
                    {t('tracker.readyFor', 'Ready for', 'के लिए तैयार')} {isDineIn ? t('tracker.serving', 'Serving', 'परोसने') : t('tracker.pickup', 'Pickup', 'लेने')}
                  </h5>
                  <p className="text-[11px] text-stone-500">
                    {isDineIn
                      ? `${t('tracker.deliveringHotTo', 'Delivering hot to', 'यहाँ परोसा जा रहा है:')} ${order.deliveryAddress || t('tracker.yourTable', 'your table', 'आपकी टेबल')}.`
                      : `${t('tracker.hotPackagedAt', 'Hot and packaged at', 'पैक होकर तैयार है:')} ${queue.counterNumber || 'Counter 1'}.`}
                  </p>
                </div>
              </div>

              {/* Step 4: Completed */}
              <div className="relative">
                <div
                  className={`absolute -left-6 top-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    currentStep >= 3
                      ? 'bg-emerald-600 text-white'
                      : 'bg-stone-200 text-stone-500'
                  }`}
                >
                  {currentStep >= 3 ? '✓' : '4'}
                </div>
                <div>
                  <h5 className="text-xs font-black text-stone-900">{t('tracker.stepCompleted', 'Completed', 'ऑर्डर पूरा हुआ')}</h5>
                  <p className="text-[11px] text-stone-500">{t('tracker.orderFulfilled', 'Order fulfilled. Enjoy your meal!', 'ऑर्डर पूरा हुआ। आपका भोजन स्वादिष्ट हो!')}</p>
                </div>
              </div>
            </div>
          </div>

          {/* ORDER TYPE & TIMING CARD */}
          <div className="bg-white border border-stone-200/90 rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs pb-3 border-b border-stone-100">
              <span className="text-stone-500 font-medium">{t('tracker.orderType', 'Order Type', 'ऑर्डर प्रकार')}</span>
              <span className="font-bold flex items-center gap-1.5 text-stone-900">
                {isDineIn && <UtensilsCrossed className="h-3.5 w-3.5 text-amber-600" />}
                {isTakeout && <ShoppingBag className="h-3.5 w-3.5 text-blue-600" />}
                {isDelivery && <Truck className="h-3.5 w-3.5 text-purple-600" />}
                {isDineIn ? `${t('tracker.dineIn', 'Dine-In', 'डाइन-इन')} (${order.deliveryAddress || t('tracker.yourTable', 'Table', 'टेबल')})` : isTakeout ? t('tracker.stallPickup', 'Stall Pickup', 'दुकान से पिकअप') : t('tracker.delivery', 'Delivery', 'होम डिलीवरी')}
              </span>
            </div>

            {order.deliveryDate && (
              <div className="flex items-center justify-between text-xs pb-3 border-b border-stone-100">
                <span className="text-stone-500 font-medium">{t('tracker.scheduledTime', 'Scheduled Time', 'नियत समय')}</span>
                <span className="font-bold text-stone-900 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                  {order.deliveryDate}
                </span>
              </div>
            )}

            {order.deliveryAddress && !isDineIn && (
              <div className="flex items-start justify-between text-xs pb-3 border-b border-stone-100">
                <span className="text-stone-500 font-medium">{t('tracker.address', 'Address', 'पता')}</span>
                <span className="font-medium text-stone-800 text-right max-w-[200px] flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                  {order.deliveryAddress}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500 font-medium">{t('tracker.paymentStatus', 'Payment Status', 'भुगतान स्थिति')}</span>
              <span
                className={`px-2 py-0.5 rounded-md font-bold text-[10px] uppercase ${
                  order.paymentStatus === 'PAID'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {order.paymentStatus || 'UNPAID'} ({order.paymentMethod || 'COD'})
              </span>
            </div>
          </div>

          {/* ITEMIZED ORDER SUMMARY */}
          <div className="bg-white border border-stone-200/90 rounded-3xl p-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-stone-500 mb-3">
              {t('tracker.itemsOrdered', 'Items Ordered', 'ऑर्डर किया गया सामान')} ({order.items.reduce((s, i) => s + (i.qty || 1), 0)})
            </h4>

            <div className="divide-y divide-stone-100">
              {order.items.map((item, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-stone-100 text-stone-800 font-bold flex items-center justify-center text-[11px]">
                      {item.qty}×
                    </span>
                    <span className="font-semibold text-stone-900">{item.name}</span>
                  </div>
                  <span className="font-bold text-stone-900">
                    {currencySymbol}
                    {((item.price || 0) * (item.qty || 1)).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>

            {order.notes && (
              <div className="mt-3 p-2.5 bg-stone-50 rounded-xl text-[11px] text-stone-600 border border-stone-200/60">
                <span className="font-bold text-stone-700 block mb-0.5">{t('tracker.specialInstructions', 'Special Instructions', 'विशेष निर्देश')}:</span>
                {order.notes}
              </div>
            )}

            <div className="mt-3 pt-3 border-t border-dashed border-stone-200 flex items-center justify-between text-sm font-black text-stone-900">
              <span>{t('tracker.totalAmount', 'Total Amount', 'कुल राशि')}</span>
              <span className="text-base text-emerald-700">
                {currencySymbol}{order.total.toFixed(2)}
              </span>
            </div>
          </div>

          {/* WHATSAPP & ACTIONS */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-md active:scale-98 transition"
            >
              <MessageCircle className="h-4 w-4" />
              <span>{t('tracker.askShopWa', 'Ask Shop on WhatsApp', 'व्हाट्सएप पर दुकान से पूछें')}</span>
            </button>

            {order.businessPhone && (
              <a
                href={`tel:${order.businessPhone.replace(/\D/g, '')}`}
                className="w-full bg-stone-100 hover:bg-stone-200 text-stone-800 py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>{t('tracker.callShop', 'Call', 'कॉल करें')} {order.businessName}</span>
              </a>
            )}
          </div>
        </div>

        {/* Footer timestamp */}
        <div className="p-4 text-center text-[10px] text-stone-400">
          {t('tracker.lastChecked', 'Last checked', 'अंतिम अपडेट')}: {lastRefreshed.toLocaleTimeString()} • {t('tracker.poweredBy', 'Powered by Commerce OS', 'Commerce OS द्वारा संचालित')}
        </div>
      </div>
    </div>
  );
}
