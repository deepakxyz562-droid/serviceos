import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { apiRequest } from '../../lib/api';
import { colors } from '../ui';

export interface CrmGroupOption {
  id: string;
  name: string;
  color?: string | null;
  memberCount?: number;
  contactCount?: number;
}

interface GroupPickerProps {
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  title?: string;
  subtitle?: string;
}

export function GroupPicker({
  selectedIds,
  onChange,
  title = 'Customer Groups (for WhatsApp Campaigns)',
  subtitle = 'Assign to groups or create a new group directly',
}: GroupPickerProps) {
  const [groups, setGroups] = useState<CrmGroupOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  const fetchGroups = async () => {
    try {
      const res = await apiRequest<{ data?: CrmGroupOption[] }>('/api/groups');
      if (Array.isArray(res?.data)) {
        setGroups(res.data);
      }
    } catch {
      // Non-fatal in offline/partial state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchGroups();
  }, []);

  const toggleGroup = (id: string) => {
    void Haptics.selectionAsync().catch(() => {});
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((g) => g !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const handleCreateGroup = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      Alert.alert('Group Name Required', 'Enter a name like "VIP Club" or "Bridal Leads".');
      return;
    }
    setSavingNew(true);
    try {
      const res = await apiRequest<{ data?: CrmGroupOption }>('/api/groups', {
        method: 'POST',
        body: { name: trimmed, type: 'manual' },
      });
      const created = res?.data;
      if (created?.id) {
        setGroups((prev) => {
          if (prev.some((g) => g.id === created.id)) return prev;
          return [...prev, created].sort((a, b) => a.name.localeCompare(b.name));
        });
        if (!selectedIds.includes(created.id)) {
          onChange([...selectedIds, created.id]);
        }
        setNewName('');
        setCreatingOpen(false);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err: unknown) {
      Alert.alert('Could Not Create Group', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create new customer group"
          onPress={() => setCreatingOpen((v) => !v)}
          style={styles.newGroupBtn}
        >
          <MaterialIcons name={creatingOpen ? 'close' : 'create-new-folder'} size={14} color="#047857" />
          <Text style={styles.newGroupBtnText}>{creatingOpen ? 'Cancel' : '+ New Group'}</Text>
        </Pressable>
      </View>

      {creatingOpen ? (
        <View style={styles.inlineCreateRow}>
          <TextInput
            value={newName}
            onChangeText={setNewName}
            placeholder="Group name (e.g. VIP Buyers, Wedding)"
            placeholderTextColor="#94A3B8"
            style={styles.inlineInput}
            returnKeyType="done"
            onSubmitEditing={() => void handleCreateGroup()}
          />
          <Pressable
            accessibilityRole="button"
            disabled={savingNew}
            onPress={() => void handleCreateGroup()}
            style={[styles.inlineSaveBtn, savingNew && { opacity: 0.6 }]}
          >
            {savingNew ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.inlineSaveText}>Create</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={styles.loadingText}>Loading groups…</Text>
        </View>
      ) : groups.length === 0 ? (
        <Text style={styles.emptyText}>
          No customer groups yet. Tap &quot;+ New Group&quot; to organize leads &amp; customers for targeted WhatsApp campaigns.
        </Text>
      ) : (
        <View style={styles.chipsWrap}>
          {groups.map((grp) => {
            const active = selectedIds.includes(grp.id);
            const count = grp.memberCount ?? grp.contactCount ?? 0;
            return (
              <Pressable
                key={grp.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                onPress={() => toggleGroup(grp.id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <MaterialIcons
                  name={active ? 'check-circle' : 'folder-open'}
                  size={14}
                  color={active ? '#047857' : '#64748B'}
                />
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {grp.name}
                  {count > 0 ? ` (${count})` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 1,
  },
  newGroupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  newGroupBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
  },
  inlineCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    color: '#0F172A',
  },
  inlineSaveBtn: {
    backgroundColor: '#009F50',
    borderRadius: 9,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 68,
  },
  inlineSaveText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  loadingText: {
    fontSize: 11.5,
    color: '#64748B',
  },
  emptyText: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 16,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  chipActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  chipTextActive: {
    color: '#047857',
    fontWeight: '800',
  },
});
