import React, { useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Action, Badge, Card, Field, colors, ui } from '../ui';
import type {
  BgosCustomLink,
  BgosCustomLinkIcon,
  BgosMediaEmbed,
  BgosPagePaymentConfig,
} from '../../types/bgos-contracts';

const ICON_PRESETS: Array<{ value: BgosCustomLinkIcon; label: string }> = [
  { value: 'link', label: 'Link' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'phone', label: 'Call' },
  { value: 'calendar', label: 'Book' },
  { value: 'shopping_bag', label: 'Store' },
  { value: 'gift', label: 'Offer' },
  { value: 'file_text', label: 'Menu/PDF' },
  { value: 'video', label: 'Video' },
  { value: 'credit_card', label: 'Pay/UPI' },
  { value: 'star', label: 'Review' },
  { value: 'app_store', label: 'App Store' },
  { value: 'play_store', label: 'Google Play' },
  { value: 'app_gallery', label: 'AppGallery' },
  { value: 'spotify', label: 'Spotify' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'threads', label: 'Threads' },
  { value: 'pinterest', label: 'Pinterest' },
];

export function MobileLinksAndUpiTab({
  customLinks,
  mediaEmbeds,
  paymentConfig,
  accent,
  publicSlug,
  whatsappNumber,
  onChangeLinks,
  onChangeEmbeds,
  onChangePayment,
}: {
  customLinks: BgosCustomLink[];
  mediaEmbeds: BgosMediaEmbed[];
  paymentConfig: BgosPagePaymentConfig;
  accent: string;
  publicSlug?: string;
  whatsappNumber?: string;
  onChangeLinks: (next: BgosCustomLink[]) => void;
  onChangeEmbeds: (next: BgosMediaEmbed[]) => void;
  onChangePayment: (next: BgosPagePaymentConfig) => void;
}) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [url, setUrl] = useState('');
  const [badge, setBadge] = useState('');
  const [icon, setIcon] = useState<BgosCustomLinkIcon>('link');
  const [featured, setFeatured] = useState(false);

  const [embedTitle, setEmbedTitle] = useState('');
  const [embedUrl, setEmbedUrl] = useState('');
  const [upiPresetTip, setUpiPresetTip] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showUpiTip = (msg: string) => {
    setUpiPresetTip(msg);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setUpiPresetTip(null), 4000);
  };

  const normalizeLinkDestination = (raw: string, linkIcon: BgosCustomLinkIcon): string => {
    const trimmed = raw.trim();
    if (linkIcon === 'credit_card' && !trimmed.includes('://')) {
      const cleaned = trimmed.replace(/[\s\u200B-\u200D\uFEFF]/g, '').replace(/^\+/, '').toLowerCase();
      if (/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(cleaned)) {
        return `upi://pay?pa=${encodeURIComponent(cleaned)}&cu=INR`;
      }
    }
    return trimmed;
  };

  const addLink = () => {
    if (!title.trim() || !url.trim()) return;
    const item: BgosCustomLink = {
      id: `lnk_${Date.now().toString(36)}`,
      title: title.trim(),
      ...(subtitle.trim() ? { subtitle: subtitle.trim() } : {}),
      url: normalizeLinkDestination(url, icon),
      icon,
      ...(badge.trim() ? { badge: badge.trim() } : {}),
      featured,
      enabled: true,
      order: customLinks.length,
    };
    onChangeLinks([...customLinks, item]);
    setTitle('');
    setSubtitle('');
    setUrl('');
    setBadge('');
    setFeatured(false);
  };

  const moveLink = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= customLinks.length) return;
    const next = [...customLinks];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onChangeLinks(next.map((item, i) => ({ ...item, order: i })));
  };

  const addEmbed = () => {
    if (!embedUrl.trim()) return;
    const nextItem: BgosMediaEmbed = {
      id: `med_${Date.now().toString(36)}`,
      type: embedUrl.includes('instagram.com') ? 'instagram' : 'youtube',
      title: embedTitle.trim() || 'Featured Video',
      url: embedUrl.trim(),
      embedUrl: embedUrl.trim(),
      enabled: true,
      order: mediaEmbeds.length,
    };
    onChangeEmbeds([...mediaEmbeds, nextItem]);
    setEmbedTitle('');
    setEmbedUrl('');
  };

  return (
    <>
      <Card>
        <Text style={ui.heading}>Quick 1-Tap Link Presets</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {whatsappNumber ? (
            <Action
              label="+ WhatsApp Chat"
              secondary
              compact
              onPress={() =>
                onChangeLinks([
                  ...customLinks,
                  {
                    id: `lnk_${Date.now().toString(36)}`,
                    title: 'Chat on WhatsApp',
                    subtitle: 'Instant reply & quotes',
                    url: `https://wa.me/${whatsappNumber.replace(/[^\d]/g, '')}`,
                    icon: 'whatsapp',
                    featured: true,
                    enabled: true,
                    order: customLinks.length,
                  },
                ])
              }
            />
          ) : null}
          <Action
            label="+ Book Slot"
            secondary
            compact
            onPress={() =>
              onChangeLinks([
                ...customLinks,
                {
                  id: `lnk_${Date.now().toString(36)}`,
                  title: 'Book an Appointment',
                  subtitle: 'Pick date & time',
                  url: `https://${publicSlug || 'business'}.bgos.site/book`,
                  icon: 'calendar',
                  featured: true,
                  enabled: true,
                  order: customLinks.length,
                },
              ])
            }
          />
          <Action
            label="+ Pay Now / UPI"
            secondary
            compact
            onPress={() => {
              const hasTarget = Boolean(paymentConfig.upiId?.trim() || paymentConfig.paymentUrl?.trim());
              if (hasTarget) {
                onChangePayment({
                  ...paymentConfig,
                  enabled: true,
                  label: paymentConfig.label?.trim() || 'Pay Now / UPI',
                });
                showUpiTip('Pay Now / UPI enabled below — tap Save Changes to publish.');
              } else {
                showUpiTip('Enter your UPI ID (VPA) or Payment URL in the Instant Pay / UPI card below.');
              }
            }}
          />
        </View>
        {upiPresetTip ? (
          <Text style={{ fontSize: 12, fontWeight: '600', color: '#4338CA', marginTop: 4 }}>
            {upiPresetTip}
          </Text>
        ) : null}
      </Card>

      <Card>
        <Text style={ui.heading}>Add Custom Link</Text>
        <Field label="Button Title" value={title} onChangeText={setTitle} placeholder="e.g. Menu PDF, Brochure, Instagram" />
        <Field
          label={icon === 'credit_card' ? 'Payment URL or UPI ID' : 'Destination URL'}
          value={url}
          onChangeText={setUrl}
          placeholder={
            icon === 'credit_card'
              ? 'https://rzp.io/... or business@okhdfcbank'
              : 'https://... or wa.me/91...'
          }
          autoCapitalize="none"
        />
        <Field label="Subtitle (optional)" value={subtitle} onChangeText={setSubtitle} placeholder="Short helper text" />
        <Field label="Badge (optional)" value={badge} onChangeText={setBadge} placeholder="NEW / OFFER / POPULAR" />

        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.ink, marginTop: 4 }}>Icon</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {ICON_PRESETS.map((opt) => {
            const active = icon === opt.value;
            return (
              <Pressable
                key={opt.value}
                onPress={() => setIcon(opt.value)}
                style={{
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: active ? accent : '#E2E8F0',
                  backgroundColor: active ? `${accent}18` : '#FFFFFF',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? accent : colors.muted }}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>Highlight as Featured Button</Text>
          <Switch value={featured} onValueChange={setFeatured} trackColor={{ true: accent }} />
        </View>

        <Action label="Add Custom Link" icon="add" onPress={addLink} disabled={!title.trim() || !url.trim()} />
      </Card>

      <Card>
        <Text style={ui.heading}>Active Links ({customLinks.length})</Text>
        {customLinks.length === 0 ? (
          <Text style={{ fontSize: 12.5, color: colors.muted }}>
            No custom links added yet. Add links above and tap Save.
          </Text>
        ) : (
          customLinks.map((item, idx) => (
            <View
              key={item.id}
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                padding: 10,
                gap: 6,
                backgroundColor: '#F8FAFC',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>{item.title}</Text>
                    {item.featured ? <Badge label="Featured" accent /> : null}
                    {item.badge ? <Badge label={item.badge} /> : null}
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 11.5, color: colors.muted }}>{item.url}</Text>
                </View>
                <Switch
                  value={item.enabled !== false}
                  onValueChange={(val) =>
                    onChangeLinks(customLinks.map((l) => (l.id === item.id ? { ...l, enabled: val } : l)))
                  }
                  trackColor={{ true: accent }}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Action label="Up" secondary compact disabled={idx === 0} onPress={() => moveLink(idx, -1)} />
                <Action
                  label="Down"
                  secondary
                  compact
                  disabled={idx === customLinks.length - 1}
                  onPress={() => moveLink(idx, 1)}
                />
                <Action
                  label="Remove"
                  danger
                  compact
                  onPress={() => onChangeLinks(customLinks.filter((l) => l.id !== item.id))}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <Card>
        <Text style={ui.heading}>YouTube &amp; Instagram Reels</Text>
        <Field label="Title" value={embedTitle} onChangeText={setEmbedTitle} placeholder="e.g. Clinic Tour or Reel" />
        <Field
          label="Video / Reel URL"
          value={embedUrl}
          onChangeText={setEmbedUrl}
          placeholder="https://youtube.com/... or instagram.com/reel/..."
          autoCapitalize="none"
        />
        <Action label="Add Video Embed" icon="play-circle-outline" secondary onPress={addEmbed} disabled={!embedUrl.trim()} />
        {mediaEmbeds.map((m) => (
          <View
            key={m.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              padding: 10,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.ink }}>{m.title}</Text>
              <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>{m.url}</Text>
            </View>
            <Pressable onPress={() => onChangeEmbeds(mediaEmbeds.filter((x) => x.id !== m.id))}>
              <MaterialIcons name="delete-outline" size={20} color="#DC2626" />
            </Pressable>
          </View>
        ))}
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={ui.heading}>Instant Pay / UPI QR Button</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>
              Customers get a scannable UPI QR + 1-tap GPay / PhonePe / Paytm launcher
            </Text>
          </View>
          <Switch
            value={Boolean(paymentConfig.enabled)}
            onValueChange={(val) => onChangePayment({ ...paymentConfig, enabled: val })}
            trackColor={{ true: accent }}
          />
        </View>
        <Field
          label="Button Label"
          value={paymentConfig.label}
          onChangeText={(v) => onChangePayment({ ...paymentConfig, label: v })}
          placeholder="Pay Now / UPI"
        />
        <Field
          label="UPI ID (VPA)"
          value={paymentConfig.upiId || ''}
          onChangeText={(v) => {
            const hadTarget = Boolean(paymentConfig.upiId?.trim() || paymentConfig.paymentUrl?.trim());
            onChangePayment({
              ...paymentConfig,
              upiId: v,
              enabled: Boolean(paymentConfig.enabled) || (!hadTarget && Boolean(v.trim())),
            });
          }}
          placeholder="business@okhdfcbank"
          autoCapitalize="none"
        />
        <Field
          label="External Payment URL (optional)"
          value={paymentConfig.paymentUrl || ''}
          onChangeText={(v) => {
            const hadTarget = Boolean(paymentConfig.upiId?.trim() || paymentConfig.paymentUrl?.trim());
            onChangePayment({
              ...paymentConfig,
              paymentUrl: v,
              enabled: Boolean(paymentConfig.enabled) || (!hadTarget && Boolean(v.trim())),
            });
          }}
          placeholder="https://rzp.io/..."
          autoCapitalize="none"
        />
        <Field
          label="Suggested Amount in ₹ (optional)"
          value={paymentConfig.suggestedAmount ? String(paymentConfig.suggestedAmount) : ''}
          onChangeText={(v) => {
            const parsed = Number(v);
            onChangePayment({
              ...paymentConfig,
              suggestedAmount: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
            });
          }}
          placeholder="499"
          keyboardType="numeric"
        />
      </Card>
    </>
  );
}
