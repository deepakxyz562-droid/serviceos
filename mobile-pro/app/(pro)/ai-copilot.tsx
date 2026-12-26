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
import { Sparkles, Send, CheckCircle2, PhoneCall, CalendarDays, FileText } from 'lucide-react-native';
import { api } from '@/lib/api';

interface ActionCard {
  intent: string;
  title: string;
  subtitle: string;
  confirmLabel: string;
  executed: boolean;
  payload: Record<string, unknown>;
}

const QUICK_PROMPTS = [
  'Quote Sarah $450 for water heater swap',
  'Who called while I was on site?',
  "What's my schedule today?",
  "Invoice today's completed jobs",
];

export default function ProAiCopilotScreen() {
  const [command, setCommand] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [actionCard, setActionCard] = useState<ActionCard | null>(null);

  async function runCommand(textToRun: string, confirm = false, payload?: Record<string, unknown>) {
    const trimmed = textToRun.trim();
    if (!trimmed) return;
    if (confirm) setConfirming(true);
    else setLoading(true);
    try {
      const data = await api.post<{ reply: string; actionCard: ActionCard }>(
        '/api/ai/copilot',
        { command: trimmed, role: 'owner', confirm, payload },
      );
      setReply(data.reply);
      setActionCard(data.actionCard);
    } catch (err) {
      setReply(err instanceof Error ? err.message : 'Unable to reach AI Copilot right now.');
    } finally {
      setLoading(false);
      setConfirming(false);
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
            <Sparkles size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#0F172A' }}>
              Fieseros AI Copilot
            </Text>
            <Text style={{ fontSize: 13, color: '#64748B' }}>
              Ask Ava to quote, check calls, schedule, or invoice
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {QUICK_PROMPTS.map((prompt) => (
            <Pressable
              key={prompt}
              onPress={() => {
                setCommand(prompt);
                runCommand(prompt, false);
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
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>{prompt}</Text>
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
            placeholder="Tell Fieseros what to do..."
            placeholderTextColor="#94A3B8"
            multiline
            style={{ minHeight: 56, fontSize: 15, color: '#0F172A' }}
          />
          <Pressable
            onPress={() => runCommand(command, false)}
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
                  Run with AI
                </Text>
              </>
            )}
          </Pressable>
        </View>

        {reply && (
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: 16,
              borderWidth: 1,
              borderColor: '#A7F3D0',
              padding: 16,
              gap: 12,
            }}
          >
            <Text style={{ fontSize: 14, color: '#0F172A', lineHeight: 20 }}>{reply}</Text>

            {actionCard && (
              <View
                style={{
                  backgroundColor: '#ECFDF5',
                  borderRadius: 12,
                  padding: 14,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {actionCard.intent === 'missed_calls_summary' ? (
                    <PhoneCall size={16} color="#059669" />
                  ) : actionCard.intent === 'today_schedule' ? (
                    <CalendarDays size={16} color="#059669" />
                  ) : (
                    <FileText size={16} color="#059669" />
                  )}
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#065F46' }}>
                    {actionCard.title}
                  </Text>
                </View>
                <Text style={{ fontSize: 13, color: '#047857' }}>{actionCard.subtitle}</Text>

                {!actionCard.executed ? (
                  <Pressable
                    onPress={() => runCommand(command, true, actionCard.payload)}
                    disabled={confirming}
                    style={{
                      backgroundColor: '#059669',
                      borderRadius: 10,
                      paddingVertical: 10,
                      alignItems: 'center',
                      marginTop: 4,
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                      {confirming ? 'Working...' : actionCard.confirmLabel}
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
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
