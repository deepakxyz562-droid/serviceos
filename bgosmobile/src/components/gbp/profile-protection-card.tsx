import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Card, Badge, colors } from '../ui';
import { apiRequest } from '../../lib/api';

type ProtectionField =
  | 'title'
  | 'phone'
  | 'website'
  | 'address'
  | 'category'
  | 'regularHours';

interface DriftItem {
  field: ProtectionField;
  label: string;
  expectedValue: string;
  liveValue: string;
  severity: 'high' | 'medium';
  autoRevertible: boolean;
}

interface ProtectionState {
  enabled: boolean;
  status: 'unconfigured' | 'protected' | 'drift_detected';
  baseline: {
    title: string;
    phone: string;
    website: string;
    address: string;
    category: string;
    capturedAt: string;
  } | null;
  drifts: DriftItem[];
  lastCheckedAt: string | null;
  lastError?: string | null;
}

export function ProfileProtectionCard({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<ProtectionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ protection: ProtectionState }>('/api/gbp/protection');
      setState(res.protection || null);
    } catch {
      // keep card resilient if offline or GBP disconnected
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (
    action: 'enable_lock' | 'disable' | 'check_now' | 'accept_live' | 'revert_drift',
    fields?: ProtectionField[],
  ) => {
    setBusy(action);
    try {
      const res = await apiRequest<{
        protection: ProtectionState;
        message?: string;
        warnings?: string[];
      }>('/api/gbp/protection', {
        method: 'POST',
        body: { action, ...(fields ? { fields } : {}) },
      });
      setState(res.protection || null);
      onChanged?.();
      if (res.warnings?.length) {
        Alert.alert('Profile Protection Notice', res.warnings[0]);
      } else if (res.message) {
        Alert.alert('Profile Protection', res.message);
      }
    } catch (err) {
      Alert.alert(
        'Profile Protection Error',
        err instanceof Error ? err.message : 'Unable to update Profile Protection',
      );
    } finally {
      setBusy(null);
    }
  };

  if (loading && !state) {
    return (
      <Card style={styles.card}>
        <View style={styles.rowCenter}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.subText}>Checking Profile Protection status...</Text>
        </View>
      </Card>
    );
  }

  const hasDrift = Boolean(state?.enabled && state.drifts.length > 0);
  const isProtected = Boolean(state?.enabled && state.drifts.length === 0);

  return (
    <Card
      style={[
        styles.card,
        hasDrift ? styles.cardDrift : isProtected ? styles.cardProtected : undefined,
      ]}
    >
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconWrap,
            hasDrift ? styles.iconDrift : isProtected ? styles.iconProtected : styles.iconNeutral,
          ]}
        >
          <MaterialIcons
            name={hasDrift ? 'gpp-maybe' : isProtected ? 'verified-user' : 'security'}
            size={20}
            color="#FFFFFF"
          />
        </View>

        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Profile Protection Lock</Text>
            <Badge
              label={
                hasDrift
                  ? `${state?.drifts.length} Drift Alert`
                  : isProtected
                    ? 'Protected'
                    : 'Not Armed'
              }
              danger={hasDrift}
              success={isProtected && !hasDrift}
            />
          </View>
          <Text style={styles.subText}>
            {hasDrift
              ? 'Live Google Profile differs from your saved owner baseline.'
              : isProtected
                ? 'Detects unauthorized competitor/Google edits & alerts you.'
                : 'Lock business name, phone, website, category & hours against unwanted edits.'}
          </Text>
        </View>
      </View>

      {hasDrift && state?.drifts.length ? (
        <View style={styles.driftList}>
          {state.drifts.map((d) => (
            <View key={d.field} style={styles.driftBox}>
              <Text style={styles.driftLabel}>{d.label}</Text>
              <Text style={styles.driftSaved}>Saved: {d.expectedValue}</Text>
              <Text style={styles.driftLive}>Live: {d.liveValue}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        {!state?.enabled ? (
          <Pressable
            onPress={() => void runAction('enable_lock')}
            disabled={busy !== null}
            style={[styles.primaryBtn, busy !== null && styles.disabledBtn]}
          >
            <MaterialIcons name="lock" size={15} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>
              {busy === 'enable_lock' ? 'Locking...' : 'Enable Protection Lock'}
            </Text>
          </Pressable>
        ) : hasDrift ? (
          <>
            <Pressable
              onPress={() => void runAction('revert_drift')}
              disabled={busy !== null}
              style={[styles.dangerBtn, busy !== null && styles.disabledBtn]}
            >
              <MaterialIcons name="restore" size={15} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>
                {busy === 'revert_drift' ? 'Reverting...' : '1-Click Revert'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void runAction('accept_live')}
              disabled={busy !== null}
              style={styles.outlineBtn}
            >
              <Text style={styles.outlineBtnText}>Accept Live</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              onPress={() => void runAction('check_now')}
              disabled={busy !== null}
              style={styles.outlineBtn}
            >
              <MaterialIcons name="refresh" size={15} color="#0F172A" />
              <Text style={styles.outlineBtnText}>
                {busy === 'check_now' ? 'Checking...' : 'Check Live Now'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void runAction('disable')}
              disabled={busy !== null}
              style={styles.ghostBtn}
            >
              <Text style={styles.ghostBtnText}>Pause</Text>
            </Pressable>
          </>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 10,
  },
  cardProtected: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F7FEF9',
  },
  cardDrift: {
    borderColor: '#FECDD3',
    backgroundColor: '#FFF1F2',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconProtected: { backgroundColor: '#0B9042' },
  iconDrift: { backgroundColor: '#E11D48' },
  iconNeutral: { backgroundColor: '#334155' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  subText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    lineHeight: 17,
  },
  driftList: {
    gap: 6,
  },
  driftBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
    padding: 10,
    gap: 2,
  },
  driftLabel: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  driftSaved: { fontSize: 11.5, color: '#047857' },
  driftLive: { fontSize: 11.5, color: '#BE123C' },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0B9042',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E11D48',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  outlineBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  ghostBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  ghostBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  disabledBtn: {
    opacity: 0.6,
  },
});
