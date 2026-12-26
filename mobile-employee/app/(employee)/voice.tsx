import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Mic, Send, CheckCircle2 } from 'lucide-react-native';
import { api } from '@/lib/api';

interface ActionCard {
  intent: string;
  title: string;
  subtitle: string;
  confirmLabel: string;
  executed: boolean;
  payload: Record<string, unknown>;
}

const FIELD_CHIPS = [
  'On my way to next job',
  'Used 2 copper valves from van stock',
  'Job finished, ready to invoice',
];

export default function EmployeeVoiceCopilotScreen() {
  const [command, setCommand] = useState('');
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [actionCard, setActionCard] = useState<ActionCard | null>(null);

  async function submitUpdate(text: string, confirm = false) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const data = await api.post<{ reply: string; actionCard: ActionCard }>(
        '/api/ai/copilot',
        { command: trimmed, role: 'employee', confirm },
      );
      setReply(data.reply);
      setActionCard(data.actionCard);
    } catch (err) {
      setReply(err instanceof Error ? err.message : 'Unable to send field update.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: '#059669',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Mic size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#0F172A' }}>
              Field Voice Assistant
            </Text>
            <Text style={{ fontSize: 13, color: '#64748B' }}>
              Hands-free job updates, parts logging &amp; completion notes
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {FIELD_CHIPS.map((chip) => (
            <Pressable
              key={chip}
              onPress={() => {
                setCommand(chip);
                submitUpdate(chip, false);
              }}
              style={{
                backgroundColor: '#FFFFFF',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 999,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>{chip}</Text>
            </Pressable>
          ))}
        </View>

        <View
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 14,
            gap: 10,
          }}
        >
          <TextInput
            value={command}
            onChangeText={setCommand}
            placeholder="Speak or type job update..."
            placeholderTextColor="#94A3B8"
            multiline
            style={{ minHeight: 56, fontSize: 15, color: '#0F172A' }}
          />
          <Pressable
            onPress={() => submitUpdate(command, false)}
            disabled={loading || !command.trim()}
            style={{
              backgroundColor: loading || !command.trim() ? '#94A3B8' : '#059669',
              borderRadius: 12,
              paddingVertical: 12,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Send size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 14 }}>
                  Log Field Update
                </Text>
              </>
            )}
          </Pressable>
        </View>

        {reply && actionCard && (
          <View
            style={{
              backgroundColor: '#ECFDF5',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#A7F3D0',
              padding: 16,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#065F46' }}>
              {actionCard.title}
            </Text>
            <Text style={{ fontSize: 13, color: '#047857' }}>{reply}</Text>
            {!actionCard.executed ? (
              <Pressable
                onPress={() => submitUpdate(command, true)}
                style={{
                  backgroundColor: '#059669',
                  borderRadius: 10,
                  paddingVertical: 10,
                  alignItems: 'center',
                  marginTop: 4,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                  {actionCard.confirmLabel}
                </Text>
              </Pressable>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <CheckCircle2 size={15} color="#059669" />
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#059669' }}>
                  {actionCard.confirmLabel}
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
