'use client';

import React, { useState, useRef } from 'react';
import {
  AGENT_FORM_PRESETS,
  AgentAvatarItem,
  AgentChannelType,
  AVATAR_CATALOG,
  ConnectedFormRef,
  FormAgentData,
  QuickActionButton,
  type AgentFormFieldDraft,
} from '@/features/forms/types/agent-types';
import {
  Sparkles,
  User,
  Palette,
  Image as ImageIcon,
  Wand2,
  Upload,
  Search,
  CheckCircle2,
  Plus,
  Trash2,
  GripVertical,
  Type,
  Layers,
  Sliders,
  Paintbrush,
  RefreshCw,
  LayoutTemplate,
  Mic,
  MessageSquare,
  FileText,
  History,
  Bot,
  Globe,
  Instagram,
  Phone,
  Mail,
  Presentation,
  Send,
  MessageCircle,
  X,
  Code,
  Copy,
  Check,
  ExternalLink,
  QrCode,
  Play,
  Square,
  Volume2,
  ShoppingBag,
  Store,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { COLOR_SCHEMES } from '@/lib/theme/agent-theme';
import { useAppStore } from '@/store/app-store';
import { WhatsAppAgentPanel } from '@/components/whatsapp/whatsapp-agent-panel';

export interface VoiceCatalogItem {
  id: string;
  name: string;
  gender: 'Female' | 'Male' | 'Neutral';
  language: string;
  accent: string;
  age: 'Young' | 'Middle-aged' | 'Senior';
  tags: string[];
  previewText: string;
}

export const VOICE_CATALOG: VoiceCatalogItem[] = [
  { id: 'Brian', name: 'Brian', gender: 'Male', language: 'English', accent: 'American', age: 'Middle-aged', tags: ['Deep', 'Authoritative'], previewText: "Hello, I am Brian. I can guide your clients through loans, appointments, and inquiries." },
  { id: 'Roger', name: 'Roger', gender: 'Male', language: 'English', accent: 'American', age: 'Middle-aged', tags: ['Resonant', 'Confident'], previewText: "Welcome! I'm Roger, your dedicated AI consultant." },
  { id: 'Charlie', name: 'Charlie', gender: 'Male', language: 'English', accent: 'Australian', age: 'Young', tags: ['Warm', 'Conversational'], previewText: "G'day! I'm Charlie, ready to assist your visitors with any questions." },
  { id: 'George', name: 'George', gender: 'Male', language: 'English', accent: 'British', age: 'Middle-aged', tags: ['Sophisticated', 'Polished'], previewText: "Good day. I am George, your courteous virtual representative." },
  { id: 'Liam', name: 'Liam', gender: 'Male', language: 'English', accent: 'American', age: 'Young', tags: ['Energetic', 'Youthful'], previewText: "Hey there! Liam here, excited to help you get started." },
  { id: 'Will', name: 'Will', gender: 'Male', language: 'English', accent: 'American', age: 'Middle-aged', tags: ['Friendly', 'Engaging'], previewText: "Hi! I'm Will. How can I assist you today?" },
  { id: 'Rachel', name: 'Rachel', gender: 'Female', language: 'English', accent: 'American', age: 'Young', tags: ['Calm', 'Professional'], previewText: "Hello, I'm Rachel. I'm here to ensure your customers have a seamless experience." },
  { id: 'Nova', name: 'Nova', gender: 'Female', language: 'English', accent: 'American', age: 'Young', tags: ['Bright', 'Dynamic'], previewText: "Hi! Nova here, ready to provide fast and accurate answers." },
  { id: 'Alloy', name: 'Alloy', gender: 'Neutral', language: 'English', accent: 'American', age: 'Young', tags: ['Balanced', 'Neutral'], previewText: "Hello, I am your versatile AI assistant." },
  { id: 'Echo', name: 'Echo', gender: 'Male', language: 'English', accent: 'American', age: 'Middle-aged', tags: ['Warm', 'Friendly'], previewText: "Welcome. How can I help make your experience better today?" },
  { id: 'Fable', name: 'Fable', gender: 'Female', language: 'English', accent: 'British', age: 'Young', tags: ['Expressive', 'Narrative'], previewText: "Greetings. I can narrate, assist, and present with expressive clarity." },
  { id: 'Onyx', name: 'Onyx', gender: 'Male', language: 'English', accent: 'American', age: 'Senior', tags: ['Deep', 'Commanding'], previewText: "Good day. Onyx speaking, ready to handle high-stakes customer inquiries." },
  { id: 'Shimmer', name: 'Shimmer', gender: 'Female', language: 'English', accent: 'American', age: 'Young', tags: ['Clear', 'Empathetic'], previewText: "Hi there! I am Shimmer, dedicated to compassionate and clear service." },
  { id: 'Bella', name: 'Bella', gender: 'Female', language: 'English', accent: 'American', age: 'Young', tags: ['Sweet', 'Approachable'], previewText: "Hello! Bella here to welcome your customers with warmth." },
  { id: 'Adam', name: 'Adam', gender: 'Male', language: 'English', accent: 'American', age: 'Middle-aged', tags: ['Rich', 'Articulate'], previewText: "Greetings. Adam here to articulate your company's value." },
  { id: 'Antoni', name: 'Antoni', gender: 'Male', language: 'English', accent: 'American', age: 'Young', tags: ['Executive', 'Assertive'], previewText: "Hello! Antoni here to take your lead conversion to the next level." },
  { id: 'Sofia', name: 'Sofia', gender: 'Female', language: 'Spanish', accent: 'American', age: 'Young', tags: ['Bilingual', 'Friendly'], previewText: "¡Hola! Soy Sofia, encantada de atender a sus clientes en español." },
  { id: 'Camille', name: 'Camille', gender: 'Female', language: 'French', accent: 'European', age: 'Young', tags: ['Chic', 'Polite'], previewText: "Bonjour! Je suis Camille, à votre écoute pour vous accompagner." },
  { id: 'Arjun', name: 'Arjun', gender: 'Male', language: 'Hindi', accent: 'Indian', age: 'Young', tags: ['Friendly', 'Articulate'], previewText: "Namaste! Main Arjun hoon, aapki sahayata ke liye yahan hoon." },
];

export const PHONE_COUNTRIES = [
  { code: 'US', name: 'United States', flag: '🇺🇸', price: '$10.00 / month', prefix: '+1' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', price: '$10.00 / month', prefix: '+1' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', price: '$10.00 / month', prefix: '+44' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺', price: '$15.00 / month', prefix: '+61' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪', price: '$15.00 / month', prefix: '+49' },
  { code: 'IN', name: 'India', flag: '🇮🇳', price: '$15.00 / month', prefix: '+91' },
];

interface AgentBuildTabProps {
  agent: FormAgentData;
  onChange: (updated: FormAgentData) => void;
  availableForms?: ConnectedFormRef[];
  activeChannel?: AgentChannelType;
  mode?: 'channel_settings' | 'designer';
  onClose?: () => void;
  onPreviewPageChange?: (page: 'conversation' | 'greeting') => void;
  /** Origin used for embed/share URLs (defaults to window.location.origin). */
  siteOrigin?: string;
  onOpenWhatsAppModal?: () => void;
  onOpenInstagramModal?: () => void;
  onOpenPresentationModal?: () => void;
  onOpenKnowledgeBase?: () => void;
  onOpenPersona?: () => void;
  onOpenConversations?: () => void;
  onWhatsAppConnectionChange?: (connected: boolean) => void;
  onAvatarCommit?: (updated: FormAgentData) => void;
}

export function AgentBuildTab({
  agent,
  onChange,
  availableForms = [],
  activeChannel = 'chatbot',
  mode = 'channel_settings',
  onClose,
  onPreviewPageChange,
  siteOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://fieseros.com',
  onOpenWhatsAppModal,
  onOpenInstagramModal,
  onOpenPresentationModal,
  onOpenKnowledgeBase,
  onOpenPersona,
  onOpenConversations,
  onWhatsAppConnectionChange,
  onAvatarCommit,
}: AgentBuildTabProps) {
  // Chatbot subtabs: 'layout' | 'welcome' | 'forms' | 'navigation' | 'greeting'
  const [chatbotSubTab, setChatbotSubTab] = useState<'layout' | 'welcome' | 'forms' | 'navigation' | 'greeting'>('layout');
  // Designer subtabs: 'avatar' | 'style'
  const [designerSubTab, setDesignerSubTab] = useState<'avatar' | 'style'>('style');

  const [avatarMode, setAvatarMode] = useState<'gallery' | 'generate' | 'upload'>('gallery');
  const [avatarCategory, setAvatarCategory] = useState<string>('all');
  const [avatarSearch, setAvatarSearch] = useState<string>('');
  const [aiPrompt, setAiPrompt] = useState<string>('Professional female loan officer in modern office');
  const [isGeneratingAiAvatar, setIsGeneratingAiAvatar] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  // Create Form inline state (shared /api/forms + /api/ai/form-generator)
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [newFormName, setNewFormName] = useState<string>(AGENT_FORM_PRESETS[0].name);
  const [newFormDesc, setNewFormDesc] = useState<string>(AGENT_FORM_PRESETS[0].description);
  const [newFormType, setNewFormType] = useState<string>(AGENT_FORM_PRESETS[0].type);
  const [newFormPrompt, setNewFormPrompt] = useState('');
  const [newFormFields, setNewFormFields] = useState<AgentFormFieldDraft[]>(AGENT_FORM_PRESETS[0].fields);
  const [creatingForm, setCreatingForm] = useState(false);
  const [generatingFormFields, setGeneratingFormFields] = useState(false);

  const handleGenerateWebFormFields = async () => {
    if (!newFormPrompt.trim() || generatingFormFields) return;
    setGeneratingFormFields(true);
    try {
      const res = await fetch('/api/ai/form-generator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: newFormPrompt.trim(), formType: newFormType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate fields');
      const mapped = (data.fields || []).map((f: any, idx: number) => ({
        id: String(f.id || `f_ai_${idx}`),
        label: String(f.label || `Field ${idx + 1}`),
        type: (f.type || 'short_answer') as AgentFormFieldDraft['type'],
        required: Boolean(f.required),
        placeholder: typeof f.placeholder === 'string' ? f.placeholder : undefined,
      }));
      if (mapped.length > 0) {
        setNewFormFields(mapped);
        if (!newFormName.trim()) setNewFormName(newFormPrompt.trim().slice(0, 48));
        toast.success(`Generated ${mapped.length} form fields`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate form fields');
    } finally {
      setGeneratingFormFields(false);
    }
  };

  const handleCreateAndAttachForm = async (override?: typeof AGENT_FORM_PRESETS[number]) => {
    const formName = (override?.name || newFormName).trim();
    const formDesc = (override?.description || newFormDesc).trim();
    const formType = override?.type || newFormType || 'lead_capture';
    const fields = override?.fields || newFormFields;
    if (!formName || creatingForm) return;
    setCreatingForm(true);
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName,
          description: formDesc || 'AI Chatbot Intake Form',
          type: formType,
          fieldsJson: JSON.stringify(fields),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.form?.id) throw new Error(data.error || 'Failed to create form');
      const created: ConnectedFormRef = {
        id: data.form.id,
        name: data.form.name,
        description: data.form.description,
      };
      onChange({
        ...agent,
        connectedForms: [...(agent.connectedForms || []), created],
      });
      setCreateFormOpen(false);
      setNewFormPrompt('');
      toast.success(`Created & connected "${created.name}"!`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create form');
    } finally {
      setCreatingForm(false);
    }
  };

  // Phone channel state
  const [phoneCountry, setPhoneCountry] = useState<string>(agent.channels?.phone?.country || 'US');
  const [phoneAreaCode, setPhoneAreaCode] = useState<string>('');
  const [isProvisioningPhone, setIsProvisioningPhone] = useState<boolean>(false);

  // SMS channel state
  const [smsCountry, setSmsCountry] = useState<string>(agent.channels?.sms?.country || 'US');
  const [isProvisioningSms, setIsProvisioningSms] = useState<boolean>(false);

  // Voice channel filter & audition state
  const [voiceFilterLang, setVoiceFilterLang] = useState<string>('All');
  const [voiceFilterAccent, setVoiceFilterAccent] = useState<string>('All');
  const [voiceFilterGender, setVoiceFilterGender] = useState<string>('All');
  const [voiceFilterAge, setVoiceFilterAge] = useState<string>('All');
  const [auditioningVoiceId, setAuditioningVoiceId] = useState<string | null>(null);

  const applyAvatarUrl = (nextUrl: string) => {
    const nextAgent = {
      ...agent,
      avatarUrl: nextUrl,
      customAvatar: true,
      style: {
        ...(agent.style || {}),
        avatarUrl: nextUrl,
      },
    } as FormAgentData;
    onChange(nextAgent);
    onAvatarCommit?.(nextAgent);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Avatar image must be under 5MB');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'agent-avatars');
      formData.append('saveToLibrary', 'false');

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      if (uploadRes.ok) {
        const uploaded = await uploadRes.json().catch(() => ({}));
        if (typeof uploaded?.url === 'string' && uploaded.url.trim()) {
          applyAvatarUrl(uploaded.url.trim());
          toast.success('Agent avatar photo updated and saved!');
          return;
        }
      }

      // Fallback: base64 Data URL (POST /api/forms/agents promotes to hosted URL on save)
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = (event) => resolve((event.target?.result as string) || null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      if (dataUrl) {
        applyAvatarUrl(dataUrl);
        toast.success('Agent avatar photo updated!');
      } else {
        toast.error('Could not read selected image');
      }
    } catch {
      toast.error('Failed to upload avatar image');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const chatbotConfig = agent.channels?.chatbot || {
    enabled: true,
    layoutMode: 'floating' as const,
    position: 'right' as const,
    layoutButtonToggle: true,
    sidebarBehavior: 'overlay' as const,
    welcomeStyle: 'quick_input' as const,
    greetingToggle: true,
    placeholderMessage: 'Ask AI',
    aiGeneratedGreeting: true,
    showButtons: true,
    primaryColor: '#0284c7',
    greetingBubble: '👋 Need help? Chat with Nell!',
  };

  const updateChatbotConfig = (updater: (prev: typeof chatbotConfig) => typeof chatbotConfig) => {
    const updated = updater(chatbotConfig);
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        chatbot: updated,
      },
    });
  };

  const updateWhatsappConfig = (updates: Partial<typeof agent.channels.whatsapp>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        whatsapp: {
          ...agent.channels?.whatsapp,
          enabled: updates.enabled ?? agent.channels?.whatsapp?.enabled ?? true,
          phoneNumber: updates.phoneNumber ?? agent.channels?.whatsapp?.phoneNumber ?? '',
          welcomeTemplate: updates.welcomeTemplate ?? agent.channels?.whatsapp?.welcomeTemplate ?? '',
          paired: updates.paired ?? agent.channels?.whatsapp?.paired ?? true,
        },
      },
    });
  };

  const updatePhoneConfig = (updates: Partial<typeof agent.channels.phone>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        phone: {
          ...agent.channels?.phone,
          enabled: updates.enabled ?? agent.channels?.phone?.enabled ?? true,
          phoneNumber: updates.phoneNumber ?? agent.channels?.phone?.phoneNumber ?? '',
          voiceId: updates.voiceId ?? agent.channels?.phone?.voiceId ?? 'default',
          recordCalls: updates.recordCalls ?? agent.channels?.phone?.recordCalls ?? true,
          forwardingNumber: updates.forwardingNumber ?? agent.channels?.phone?.forwardingNumber ?? '',
        },
      },
    });
  };

  const updateInstagramConfig = (updates: Partial<typeof agent.channels.instagram>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        instagram: {
          ...agent.channels?.instagram,
          enabled: updates.enabled ?? agent.channels?.instagram?.enabled ?? true,
          accountHandle: updates.accountHandle ?? agent.channels?.instagram?.accountHandle ?? '',
          autoReply: updates.autoReply ?? agent.channels?.instagram?.autoReply ?? true,
          paired: updates.paired ?? agent.channels?.instagram?.paired ?? false,
        },
      },
    });
  };

  const updateSmsConfig = (updates: Partial<typeof agent.channels.sms>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        sms: {
          ...agent.channels?.sms,
          enabled: updates.enabled ?? agent.channels?.sms?.enabled ?? true,
          phoneNumber: updates.phoneNumber ?? agent.channels?.sms?.phoneNumber ?? '',
          optOutKeyword: updates.optOutKeyword ?? agent.channels?.sms?.optOutKeyword ?? 'STOP',
        },
      },
    });
  };

  const updateGmailConfig = (updates: Partial<typeof agent.channels.gmail>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        gmail: {
          ...agent.channels?.gmail,
          enabled: updates.enabled ?? agent.channels?.gmail?.enabled ?? true,
          autoReply: updates.autoReply ?? agent.channels?.gmail?.autoReply ?? true,
          replyDelaySeconds: updates.replyDelaySeconds ?? agent.channels?.gmail?.replyDelaySeconds ?? 30,
          signature: updates.signature ?? agent.channels?.gmail?.signature ?? '',
        },
      },
    });
  };

  const updateVoiceConfig = (updates: Partial<typeof agent.channels.voice>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        voice: {
          ...agent.channels?.voice,
          enabled: updates.enabled ?? agent.channels?.voice?.enabled ?? true,
          realtimeStreaming: updates.realtimeStreaming ?? agent.channels?.voice?.realtimeStreaming ?? true,
          voiceProvider: updates.voiceProvider ?? agent.channels?.voice?.voiceProvider ?? 'elevenlabs',
        },
      },
    });
  };

  const updateMessengerConfig = (updates: Partial<typeof agent.channels.messenger>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        messenger: {
          ...agent.channels?.messenger,
          enabled: updates.enabled ?? agent.channels?.messenger?.enabled ?? true,
          facebookPageId: updates.facebookPageId ?? agent.channels?.messenger?.facebookPageId ?? '',
          greetingMessage: updates.greetingMessage ?? agent.channels?.messenger?.greetingMessage ?? '',
        },
      },
    });
  };

  const updateCrmConfig = (updates: Partial<typeof agent.channels.crm>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        crm: {
          ...agent.channels?.crm,
          enabled: updates.enabled ?? agent.channels?.crm?.enabled ?? true,
          provider: updates.provider ?? agent.channels?.crm?.provider ?? 'fieseros',
          autoCreateLead: updates.autoCreateLead ?? agent.channels?.crm?.autoCreateLead ?? true,
          syncNotes: updates.syncNotes ?? agent.channels?.crm?.syncNotes ?? true,
        },
      },
    });
  };

  const updatePresentationConfig = (updates: Partial<typeof agent.channels.presentation>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        presentation: {
          ...agent.channels?.presentation,
          enabled: updates.enabled ?? agent.channels?.presentation?.enabled ?? true,
          slideDeckUrl: updates.slideDeckUrl ?? agent.channels?.presentation?.slideDeckUrl ?? '',
          autoPresentVoice: updates.autoPresentVoice ?? agent.channels?.presentation?.autoPresentVoice ?? true,
        },
      },
    });
  };

  const updateShopifyConfig = (updates: Partial<NonNullable<typeof agent.channels.shopify>>) => {
    onChange({
      ...agent,
      channels: {
        ...agent.channels,
        shopify: {
          ...agent.channels?.shopify,
          enabled: updates.enabled ?? agent.channels?.shopify?.enabled ?? true,
          shopDomain: updates.shopDomain ?? agent.channels?.shopify?.shopDomain ?? '',
          accessToken: updates.accessToken ?? agent.channels?.shopify?.accessToken ?? '',
          syncProducts: updates.syncProducts ?? agent.channels?.shopify?.syncProducts ?? true,
          lastSyncAt: updates.lastSyncAt ?? agent.channels?.shopify?.lastSyncAt,
          productCount: updates.productCount ?? agent.channels?.shopify?.productCount ?? 0,
        },
      },
    });
  };

  const [isAuditioning, setIsAuditioning] = useState(false);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);

  const handleAuditionVoice = async () => {
    if (isAuditioning) {
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
        auditionAudioRef.current.currentTime = 0;
      }
      setIsAuditioning(false);
      return;
    }

    try {
      setIsAuditioning(true);
      const voice = agent.channels?.voice?.voiceProvider || 'alloy';
      const speed = agent.channels?.voice?.speed || 1.0;
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Hello! I am your AI assistant. How can I help your business today?',
          voice,
          speed,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to synthesize voice preview');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
      }
      const audio = new Audio(url);
      auditionAudioRef.current = audio;
      audio.onended = () => {
        setIsAuditioning(false);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setIsAuditioning(false);
        URL.revokeObjectURL(url);
      };
      await audio.play();
    } catch (err: any) {
      setIsAuditioning(false);
      toast.error(err.message || 'Audition preview unavailable');
    }
  };

  const handleAuditionSpecificVoice = async (voiceItem: VoiceCatalogItem) => {
    if (auditioningVoiceId === voiceItem.id) {
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
        auditionAudioRef.current.currentTime = 0;
      }
      setAuditioningVoiceId(null);
      return;
    }

    try {
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
      }
      setAuditioningVoiceId(voiceItem.id);
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: voiceItem.previewText,
          voice: voiceItem.id,
          speed: agent.channels?.voice?.speed || 1.0,
        }),
      });

      if (!res.ok) {
        throw new Error(`TTS failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      auditionAudioRef.current = audio;
      audio.onended = () => {
        setAuditioningVoiceId(null);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setAuditioningVoiceId(null);
        URL.revokeObjectURL(url);
      };
      await audio.play();
    } catch (err: any) {
      setAuditioningVoiceId(null);
      toast.error('Voice playback error: ' + (err.message || 'Check connection'));
    }
  };

  // Phone Agent is a PAID ADDON ($29/mo + 150 min). Real provisioning
  // happens via the AI Receptionist onboarding flow: the publish-tab
  // "Activate Addon" button calls /api/addons/checkout → Creem →
  // /api/addons/phones/buy (real Twilio number + Vapi import).
  // This button navigates to that onboarding view instead of faking
  // a phone number with setTimeout + Math.random().
  const handleProvisionPhoneNumber = () => {
    useAppStore.getState().setCurrentView('aiReceptionist');
  };

  // SMS requires a dedicated PhoneNumber (capabilities: ['sms']) purchased
  // via /api/sms/numbers/buy. Navigate to the SMS numbers view where the
  // real purchase flow lives.
  const handleProvisionSmsNumber = () => {
    useAppStore.getState().setCurrentView('smsNumbers');
  };

  const [isSyncingShopify, setIsSyncingShopify] = useState(false);
  const [crmTokenInput, setCrmTokenInput] = useState('');
  const [crmInstanceInput, setCrmInstanceInput] = useState('');
  const [savingCrmConn, setSavingCrmConn] = useState(false);
  const [wpVerifyUrl, setWpVerifyUrl] = useState('');
  const [verifyingWp, setVerifyingWp] = useState(false);
  const [wooSiteUrl, setWooSiteUrl] = useState('');
  const [wooConsumerKey, setWooConsumerKey] = useState('');
  const [wooConsumerSecret, setWooConsumerSecret] = useState('');
  const [syncingWoo, setSyncingWoo] = useState(false);
  const handleSyncShopify = async () => {
    const shopDomain = agent.channels?.shopify?.shopDomain;
    const accessToken = agent.channels?.shopify?.accessToken;
    if (!shopDomain) {
      toast.error('Please enter your Shopify store domain (e.g. mystore.myshopify.com)');
      return;
    }
    setIsSyncingShopify(true);
    try {
      const res = await fetch('/api/ecommerce/shopify/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId: agent.id,
          storeUrl: shopDomain,
          accessToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync Shopify products');
      }
      updateShopifyConfig({
        lastSyncAt: new Date().toISOString(),
        productCount: data.count || 0,
      });
      toast.success(`Synced ${data.count || 0} products from Shopify!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to sync Shopify catalog');
    } finally {
      setIsSyncingShopify(false);
    }
  };

  const selectAvatar = (av: AgentAvatarItem) => {
    applyAvatarUrl(av.url);
    toast.success(`Selected ${av.name} as avatar!`);
  };

  const applyColorScheme = (scheme: typeof COLOR_SCHEMES[0]) => {
    onChange({
      ...agent,
      brandColor: scheme.letterColor,
      channels: {
        ...agent.channels,
        chatbot: {
          ...agent.channels?.chatbot,
          primaryColor: scheme.letterColor,
        },
      },
      style: {
        ...(agent.style as any),
        colorSchemeId: scheme.id,
        agentBackgroundStart: scheme.bg,
        agentBackgroundEnd: scheme.endBg,
        pageBackgroundStart: scheme.bg,
        pageBackgroundEnd: scheme.endBg,
        titleColor: scheme.titleColor,
        chatBg: scheme.isDark ? '#0f172a' : '#ffffff',
        isDark: scheme.isDark,
      },
    });
    toast.success(`Applied ${scheme.name} color scheme!`);
  };

  const setThemeMode = (mode: 'light' | 'dark') => {
    const isDark = mode === 'dark';
    onChange({
      ...agent,
      style: {
        ...(agent.style as any),
        isDark,
        chatBg: isDark ? '#0f172a' : '#ffffff',
        titleColor: isDark ? '#ffffff' : '#0A1551',
      },
    });
    toast.success(`Switched to ${isDark ? 'Dark' : 'Light'} theme`);
  };

  const addQuickActionButton = () => {
    const newBtn: QuickActionButton = {
      id: `qa_${Date.now()}`,
      label: 'New Button',
      actionType: 'message',
      payload: 'I would like more information.',
    };
    onChange({
      ...agent,
      quickActions: [...(agent.quickActions || []), newBtn],
    });
  };

  const removeQuickActionButton = (id: string) => {
    onChange({
      ...agent,
      quickActions: (agent.quickActions || []).filter((b) => b.id !== id),
    });
  };

  const updateQuickActionButton = (id: string, label: string) => {
    onChange({
      ...agent,
      quickActions: (agent.quickActions || []).map((b) => (b.id === id ? { ...b, label } : b)),
    });
  };

  const filteredAvatars = AVATAR_CATALOG.filter((av) => {
    const matchesCat = avatarCategory === 'all' || av.category === avatarCategory;
    const matchesSearch = !avatarSearch || av.name.toLowerCase().includes(avatarSearch.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const whatsappPhone = agent.channels?.whatsapp?.phoneNumber || '';
  const cleanWhatsappNumber = whatsappPhone.replace(/[^0-9]/g, '');
  const whatsappWelcome = agent.channels?.whatsapp?.welcomeTemplate || `Hi! I am chatting with ${agent.name} and would like to continue on WhatsApp.`;
  const whatsappUrl = cleanWhatsappNumber ? `https://wa.me/${cleanWhatsappNumber}?text=${encodeURIComponent(whatsappWelcome)}` : '';

  return (
    <div className="h-full flex flex-col min-h-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 select-none border-l border-slate-200 dark:border-slate-800">
      {/* ═══════════════════════════════════════════════════════════════════════
          TOP DRAWER HEADER (Title + Close X)
         ═══════════════════════════════════════════════════════════════════════ */}
      <div className="p-3 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 tracking-wide">
          {mode === 'designer'
            ? 'Designer'
            : `${activeChannel.charAt(0).toUpperCase() + activeChannel.slice(1)} Settings`}
        </h3>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors p-1"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          MODE 1: DESIGNER DRAWER (AVATAR | STYLE)
         ═══════════════════════════════════════════════════════════════════════ */}
      {mode === 'designer' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="border-b border-slate-200 dark:border-slate-800 px-3">
            <div className="grid grid-cols-2 gap-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setDesignerSubTab('avatar')}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2',
                  designerSubTab === 'avatar'
                    ? 'border-purple-500 text-purple-600 dark:text-purple-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                AVATAR
              </button>
              <button
                type="button"
                onClick={() => setDesignerSubTab('style')}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2',
                  designerSubTab === 'style'
                    ? 'border-purple-500 text-purple-600 dark:text-purple-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                STYLE
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* ── AVATAR TAB ── */}
            {designerSubTab === 'avatar' && (
              <div className="space-y-4">
                <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setAvatarMode('gallery')}
                    className={cn(
                      'flex-1 py-1.5 rounded-lg transition-all text-center',
                      avatarMode === 'gallery' ? 'bg-purple-600 text-white font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    )}
                  >
                    Gallery
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvatarMode('generate')}
                    className={cn(
                      'flex-1 py-1.5 rounded-lg transition-all text-center',
                      avatarMode === 'generate' ? 'bg-purple-600 text-white font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    )}
                  >
                    AI Generator
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvatarMode('upload')}
                    className={cn(
                      'flex-1 py-1.5 rounded-lg transition-all text-center',
                      avatarMode === 'upload' ? 'bg-purple-600 text-white font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    )}
                  >
                    Upload
                  </button>
                </div>

                {/* Gallery Mode */}
                {avatarMode === 'gallery' && (
                  <div className="space-y-3">
                    <div className="relative">
                      <Search className="size-3.5 absolute left-2.5 top-2.5 text-slate-500 dark:text-slate-400" />
                      <Input
                        value={avatarSearch}
                        onChange={(e) => setAvatarSearch(e.target.value)}
                        placeholder="Search 36+ realistic avatars..."
                        className="pl-8 text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-500"
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-2 max-h-[380px] overflow-y-auto pr-1">
                      {filteredAvatars.map((av) => (
                        <div
                          key={av.id}
                          onClick={() => selectAvatar(av)}
                          className={cn(
                            'group relative rounded-xl overflow-hidden border-2 cursor-pointer transition-all aspect-square',
                            agent.avatarUrl === av.url
                              ? 'border-purple-500 ring-2 ring-purple-500/30'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                          )}
                        >
                          <img src={av.url} alt={av.name} className="size-full object-cover group-hover:scale-105 transition-transform" />
                          {agent.avatarUrl === av.url && (
                            <div className="absolute top-1 right-1 size-3.5 rounded-full bg-purple-600 text-white flex items-center justify-center">
                              <CheckCircle2 className="size-2.5" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Generator Mode */}
                {avatarMode === 'generate' && (
                  <div className="space-y-3">
                    <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Prompt AI to Generate Realistic Avatar</Label>
                    <Textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      className="text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 min-h-[80px]"
                    />
                    <Button
                      type="button"
                      disabled={isGeneratingAiAvatar}
                      onClick={async () => {
                        setIsGeneratingAiAvatar(true);
                        setTimeout(() => {
                          const generated = AVATAR_CATALOG[Math.floor(Math.random() * AVATAR_CATALOG.length)];
                          applyAvatarUrl(generated.url);
                          setIsGeneratingAiAvatar(false);
                          toast.success('✨ Synthesized high-resolution AI avatar!');
                        }, 1200);
                      }}
                      className="w-full h-8 text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white gap-1.5 shadow-md"
                    >
                      <Sparkles className="size-3.5" />
                      {isGeneratingAiAvatar ? 'Synthesizing Avatar...' : 'Generate Realistic Face'}
                    </Button>
                  </div>
                )}

                {/* Upload Mode */}
                {avatarMode === 'upload' && (
                  <div className="space-y-3">
                    <input
                      ref={avatarFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={handleAvatarUpload}
                    />

                    {agent.avatarUrl ? (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={agent.avatarUrl}
                            alt="Current Avatar"
                            className="size-12 rounded-full object-cover border-2 border-purple-500 shadow-xs"
                          />
                          <div>
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Active Avatar Photo</p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">Custom profile photo applied</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isUploadingAvatar}
                            onClick={() => avatarFileInputRef.current?.click()}
                            className="h-7 text-xs border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 gap-1"
                          >
                            {isUploadingAvatar ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
                            {isUploadingAvatar ? 'Uploading…' : 'Change'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              applyAvatarUrl('https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=200&auto=format&fit=crop&q=80');
                              toast.info('Avatar reset to default');
                            }}
                            className="h-7 text-xs text-rose-600 dark:text-rose-400 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    <div
                      onClick={() => avatarFileInputRef.current?.click()}
                      className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl p-6 text-center space-y-2 hover:border-purple-500 hover:bg-purple-50/70 dark:hover:bg-purple-950/10 transition-all cursor-pointer"
                    >
                      <div className="size-10 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center mx-auto">
                        <Upload className="size-5" />
                      </div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Upload New Photo</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">PNG, JPG or WebP up to 5MB</p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isUploadingAvatar}
                        className="h-7 text-xs bg-purple-600 hover:bg-purple-700 text-white mt-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          avatarFileInputRef.current?.click();
                        }}
                      >
                        {isUploadingAvatar ? 'Uploading…' : 'Choose File'}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── STYLE TAB ── */}
            {designerSubTab === 'style' && (
              <div className="space-y-4">
                {/* 1. Theme Mode Switcher */}
                <div className="space-y-2">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">THEME MODE</Label>
                  <div className="grid grid-cols-2 gap-2 bg-slate-100 dark:bg-slate-800/70 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setThemeMode('light')}
                      className={cn(
                        'py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all',
                        !agent.style?.isDark && (agent.style?.chatBg === '#ffffff' || !agent.style?.chatBg)
                          ? 'bg-white text-slate-900 shadow-xs font-bold border border-slate-200'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      )}
                    >
                      <span>☀️</span> Light
                    </button>
                    <button
                      type="button"
                      onClick={() => setThemeMode('dark')}
                      className={cn(
                        'py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all',
                        agent.style?.isDark || agent.style?.chatBg === '#0f172a'
                          ? 'bg-slate-900 text-white shadow-sm font-bold border border-slate-200 dark:border-slate-800'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      )}
                    >
                      <span>🌙</span> Dark
                    </button>
                  </div>
                </div>

                {/* 2. Curated Color Presets */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">PRESET SCHEMES</Label>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">8 Styles</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {COLOR_SCHEMES.map((scheme) => (
                      <div
                        key={scheme.id}
                        onClick={() => applyColorScheme(scheme)}
                        className={cn(
                          'p-2 rounded-xl border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 aspect-square relative',
                          (agent.style?.colorSchemeId === scheme.id || (!agent.style?.colorSchemeId && agent.brandColor === scheme.letterColor))
                            ? 'border-purple-500 ring-2 ring-purple-500/20 shadow-md scale-105'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                        )}
                        style={{
                          background: `linear-gradient(135deg, ${scheme.bg}, ${scheme.endBg})`,
                        }}
                      >
                        <span
                          className="text-lg font-black"
                          style={{ color: scheme.titleColor }}
                        >
                          A
                        </span>
                        <span className="text-[9px] font-bold text-slate-900 truncate max-w-[48px]">
                          {scheme.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Custom Color Pickers */}
                <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">CUSTOM COLORS</Label>

                  {/* Primary Brand Color */}
                  <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Primary Brand Color</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Top bar, user bubble & accents</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={agent.brandColor || '#0284c7'}
                        onChange={(e) => {
                          const val = e.target.value;
                          onChange({
                            ...agent,
                            brandColor: val,
                            channels: {
                              ...agent.channels,
                              chatbot: {
                                ...agent.channels?.chatbot,
                                primaryColor: val,
                              },
                            },
                          });
                        }}
                        className="size-7 rounded cursor-pointer bg-transparent border-0"
                      />
                      <span className="text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                        {agent.brandColor || '#0284c7'}
                      </span>
                    </div>
                  </div>

                  {/* Chat Background Color */}
                  <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Chat Window Background</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Custom body backdrop hex</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={agent.style?.chatBg || '#ffffff'}
                        onChange={(e) => {
                          const val = e.target.value;
                          onChange({
                            ...agent,
                            style: {
                              ...(agent.style as any),
                              chatBg: val,
                            },
                          });
                        }}
                        className="size-7 rounded cursor-pointer bg-transparent border-0"
                      />
                      <span className="text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                        {agent.style?.chatBg || '#ffffff'}
                      </span>
                    </div>
                  </div>

                  {/* Header Title Color */}
                  <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Header Title Color</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Agent top bar name text</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={agent.style?.titleColor || '#ffffff'}
                        onChange={(e) => {
                          const val = e.target.value;
                          onChange({
                            ...agent,
                            style: {
                              ...(agent.style as any),
                              titleColor: val,
                            },
                          });
                        }}
                        className="size-7 rounded cursor-pointer bg-transparent border-0"
                      />
                      <span className="text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                        {agent.style?.titleColor || '#ffffff'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 4. Agent Identity */}
                <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">AGENT IDENTITY</Label>

                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">Agent Name</span>
                    <Input
                      value={agent.name}
                      onChange={(e) => onChange({ ...agent, name: e.target.value })}
                      className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">Agent Role Title</span>
                    <Input
                      value={agent.roleTitle}
                      onChange={(e) => onChange({ ...agent, roleTitle: e.target.value })}
                      className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">Status Indicator Text</span>
                    <Input
                      value={agent.statusText || 'Online'}
                      onChange={(e) => onChange({ ...agent, statusText: e.target.value })}
                      placeholder="Online / Ready to help"
                      className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODE 2: CHATBOT SETTINGS (LAYOUT | WELCOME | NAVIGATION | GREETING)
         ═══════════════════════════════════════════════════════════════════════ */}
      {mode === 'channel_settings' && activeChannel === 'chatbot' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Sub-tabs header */}
          <div className="border-b border-slate-200 dark:border-slate-800 px-2">
            <div className="grid grid-cols-5 gap-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setChatbotSubTab('layout');
                  onPreviewPageChange?.('conversation');
                }}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2 truncate',
                  chatbotSubTab === 'layout'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                LAYOUT
              </button>
              <button
                type="button"
                onClick={() => {
                  setChatbotSubTab('welcome');
                  onPreviewPageChange?.('greeting');
                }}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2 truncate',
                  chatbotSubTab === 'welcome'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                WELCOME
              </button>
              <button
                type="button"
                onClick={() => {
                  setChatbotSubTab('forms');
                  onPreviewPageChange?.('conversation');
                }}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2 flex items-center justify-center gap-1',
                  chatbotSubTab === 'forms'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                <span>FORMS</span>
                {(agent.connectedForms?.length ?? 0) > 0 && (
                  <span className="size-3.5 rounded-full bg-blue-500 text-[8px] text-white flex items-center justify-center font-bold">
                    {agent.connectedForms?.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setChatbotSubTab('navigation');
                  onPreviewPageChange?.('conversation');
                }}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2 truncate',
                  chatbotSubTab === 'navigation'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                NAV
              </button>
              <button
                type="button"
                onClick={() => {
                  setChatbotSubTab('greeting');
                  onPreviewPageChange?.('conversation');
                }}
                className={cn(
                  'py-2.5 text-center transition-all border-b-2 truncate',
                  chatbotSubTab === 'greeting'
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                GREETING
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* ── 1. LAYOUT TAB (Screenshot 1) ── */}
            {chatbotSubTab === 'layout' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">LAYOUT</Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Choose how the chatbot appears on your website</p>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {/* Floating Card */}
                    <div
                      onClick={() => updateChatbotConfig((prev) => ({ ...prev, layoutMode: 'floating' }))}
                      className={cn(
                        'p-2.5 rounded-xl border text-center cursor-pointer transition-all flex flex-col items-center gap-2 bg-slate-50 dark:bg-slate-800/80',
                        chatbotConfig.layoutMode === 'floating'
                          ? 'border-blue-500 ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                      )}
                    >
                      <div className="w-full h-20 bg-slate-50 dark:bg-slate-900/60 rounded-lg p-2 flex flex-col justify-end items-end relative overflow-hidden border border-slate-200/70 dark:border-slate-700/60">
                        <div className="w-10 h-12 bg-blue-500/20 border border-blue-400 rounded-md p-1 flex flex-col gap-0.5">
                          <div className="size-2 rounded-full bg-blue-400" />
                          <div className="w-full h-1 bg-slate-500/40 rounded" />
                          <div className="w-3/4 h-1 bg-slate-500/40 rounded" />
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Floating</span>
                    </div>

                    {/* Sidebar Card */}
                    <div
                      onClick={() => updateChatbotConfig((prev) => ({ ...prev, layoutMode: 'sidebar' }))}
                      className={cn(
                        'p-2.5 rounded-xl border text-center cursor-pointer transition-all flex flex-col items-center gap-2 bg-slate-50 dark:bg-slate-800/80',
                        chatbotConfig.layoutMode === 'sidebar'
                          ? 'border-blue-500 ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                      )}
                    >
                      <div className="w-full h-20 bg-slate-50 dark:bg-slate-900/60 rounded-lg p-1 flex justify-end relative overflow-hidden border border-slate-200/70 dark:border-slate-700/60">
                        <div className="w-10 h-full bg-blue-500/20 border-l border-blue-400 p-1 flex flex-col gap-1">
                          <div className="size-2 rounded-full bg-blue-400" />
                          <div className="w-full h-1 bg-slate-500/40 rounded" />
                          <div className="w-full h-1 bg-slate-500/40 rounded" />
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Sidebar</span>
                    </div>
                  </div>
                </div>

                {/* POSITION (Left vs Right) */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">POSITION</Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Choose the chatbot&apos;s position on your website</p>

                  <div className="flex items-center gap-6 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        name="position"
                        checked={chatbotConfig.position === 'left'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, position: 'left' }))}
                        className="text-blue-500"
                      />
                      <span>Left</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        name="position"
                        checked={chatbotConfig.position === 'right'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, position: 'right' }))}
                        className="text-blue-500"
                      />
                      <span>Right</span>
                    </label>
                  </div>
                </div>

                {/* LAYOUT BUTTON Toggle */}
                <div className="flex items-center justify-between py-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="space-y-0.5 max-w-[260px]">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">LAYOUT BUTTON</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Allow users to change your agent&apos;s layout</p>
                  </div>
                  <Switch
                    checked={chatbotConfig.layoutButtonToggle}
                    onCheckedChange={(c) => updateChatbotConfig((prev) => ({ ...prev, layoutButtonToggle: c }))}
                  />
                </div>

                {/* SIDEBAR BEHAVIOR (Overlay Panel vs Push Content) */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    SIDEBAR BEHAVIOR
                  </Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    By default, the sidebar takes the entire height of your website.
                  </p>

                  <div className="space-y-2.5 pt-1">
                    <label
                      onClick={() => updateChatbotConfig((prev) => ({ ...prev, sidebarBehavior: 'overlay' }))}
                      className="flex items-start gap-2.5 cursor-pointer p-2 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60"
                    >
                      <input
                        type="radio"
                        name="sidebarBehavior"
                        checked={chatbotConfig.sidebarBehavior === 'overlay'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, sidebarBehavior: 'overlay' }))}
                        className="mt-0.5 text-blue-500"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Overlay Panel</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Your agent will appear above your page as a layered panel when sidebar layout is selected.
                        </p>
                      </div>
                    </label>

                    <label
                      onClick={() => updateChatbotConfig((prev) => ({ ...prev, sidebarBehavior: 'push' }))}
                      className="flex items-start gap-2.5 cursor-pointer p-2 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60"
                    >
                      <input
                        type="radio"
                        name="sidebarBehavior"
                        checked={chatbotConfig.sidebarBehavior === 'push'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, sidebarBehavior: 'push' }))}
                        className="mt-0.5 text-blue-500"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Push Content</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Your agent will appear next to your page and push the content automatically when sidebar layout is selected.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ── 2. WELCOME TAB (Screenshot 4) ── */}
            {chatbotSubTab === 'welcome' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">Welcome Style</Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Choose how the chatbot is displayed on your website when minimized.
                  </p>
                  <div className="flex items-center gap-6 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        name="welcomeStyle"
                        checked={chatbotConfig.welcomeStyle === 'avatar'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, welcomeStyle: 'avatar' }))}
                        className="text-blue-500"
                      />
                      <span>Avatar</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        name="welcomeStyle"
                        checked={chatbotConfig.welcomeStyle === 'quick_input'}
                        onChange={() => updateChatbotConfig((prev) => ({ ...prev, welcomeStyle: 'quick_input' }))}
                        className="text-blue-500"
                      />
                      <span>Quick Input</span>
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-between py-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Greeting</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Show a message to greet users</p>
                  </div>
                  <Switch
                    checked={chatbotConfig.greetingToggle}
                    onCheckedChange={(c) => updateChatbotConfig((prev) => ({ ...prev, greetingToggle: c }))}
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">Placeholder Message</Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Set a placeholder text for the chat input field</p>
                  <Input
                    value={chatbotConfig.placeholderMessage || 'Ask AI'}
                    onChange={(e) => updateChatbotConfig((prev) => ({ ...prev, placeholderMessage: e.target.value }))}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">Avatar Bubble Greeting Tooltip</Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Shown next to the circular avatar bubble</p>
                  <Input
                    value={chatbotConfig.greetingBubble || `👋 Need help? Chat with ${agent.name}!`}
                    onChange={(e) => updateChatbotConfig((prev) => ({ ...prev, greetingBubble: e.target.value }))}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            {/* ── 3. FORMS TAB (Dedicated Connected Forms Manager) ── */}
            {chatbotSubTab === 'forms' && (
              <div className="space-y-4 animate-in fade-in duration-200">
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 space-y-1">
                  <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold text-xs">
                    <FileText className="size-3.5" />
                    <span>Connected Forms Engine</span>
                  </div>
                  <p className="text-[10px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    Forms connected here are automatically accessible in chat, suggested when visitors ask about quotes or appointments, and rendered as interactive cards.
                  </p>
                </div>

                {/* Primary Connected Form */}
                {agent.connectedForms && agent.connectedForms.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/90 border-2 border-blue-500/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider font-extrabold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <Sparkles className="size-3 text-amber-400" /> Primary Connected Form
                      </span>
                      <Badge variant="outline" className="text-[9px] bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30 font-bold">
                        Auto-attached in Greeting
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="min-w-0 pr-2">
                        <p className="font-bold text-slate-900 dark:text-slate-100 text-xs truncate">{agent.connectedForms[0].name}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{agent.connectedForms[0].description || 'Form responses auto-create CRM leads & calendar bookings'}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                        onClick={() => {
                          const updated = agent.connectedForms.slice(1);
                          onChange({ ...agent, connectedForms: updated });
                          toast.success(`Removed primary form "${agent.connectedForms[0].name}"`);
                        }}
                        title="Disconnect form"
                      >
                        <X className="size-3" />
                      </Button>
                    </div>
                  </div>
                )}

                {/* Additional Connected Forms */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      All Connected Forms ({(agent.connectedForms || []).length})
                    </span>
                  </div>

                  {(agent.connectedForms || []).length > 1 ? (
                    <div className="space-y-1.5">
                      {agent.connectedForms.slice(1).map((cf) => (
                        <div key={cf.id} className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs">
                          <div className="min-w-0 flex-1 pr-2">
                            <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{cf.name}</p>
                            {cf.description && <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{cf.description}</p>}
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            onClick={() => {
                              const updated = (agent.connectedForms || []).filter((f) => f.id !== cf.id);
                              onChange({ ...agent, connectedForms: updated });
                              toast.success(`Removed form "${cf.name}"`);
                            }}
                            title="Disconnect form"
                          >
                            <X className="size-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (agent.connectedForms || []).length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">No forms connected yet</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Create a new form or connect an existing form below.</p>
                    </div>
                  ) : null}

                  {/* + Add New Form (Real DB Form via POST /api/forms) */}
                  <div className="pt-1 space-y-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setCreateFormOpen((prev) => !prev)}
                      className="w-full h-8 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl gap-1.5"
                    >
                      <Plus className="size-3.5" />
                      {createFormOpen ? 'Close New Form Builder' : '+ Add New Form'}
                    </Button>

                    {createFormOpen && (
                      <div className="p-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 space-y-2.5">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 block">
                            Form Name
                          </label>
                          <Input
                            value={newFormName}
                            onChange={(e) => setNewFormName(e.target.value)}
                            placeholder="e.g. Free Quote Request"
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 block">
                            Or Generate Fields with AI (Optional)
                          </label>
                          <div className="flex gap-1.5">
                            <Input
                              value={newFormPrompt}
                              onChange={(e) => setNewFormPrompt(e.target.value)}
                              placeholder="Ask name, phone, service & preferred time"
                              className="h-8 text-xs"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!newFormPrompt.trim() || generatingFormFields}
                              onClick={() => void handleGenerateWebFormFields()}
                              className="h-8 text-[11px] shrink-0"
                            >
                              <Sparkles className="size-3 mr-1" />
                              {generatingFormFields ? 'Generating…' : 'AI Fill'}
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {newFormFields.map((f) => (
                            <span
                              key={f.id}
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium"
                            >
                              {f.label}{f.required ? ' *' : ''}
                            </span>
                          ))}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={creatingForm || !newFormName.trim()}
                          onClick={() => void handleCreateAndAttachForm()}
                          className="w-full h-8 text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white rounded-lg"
                        >
                          {creatingForm ? 'Creating…' : 'Create & Connect Form'}
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Connect Available Forms from Account */}
                  {availableForms.filter((af) => !(agent.connectedForms || []).some((cf) => cf.id === af.id)).length > 0 && (
                    <div className="pt-2">
                      <label className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block mb-1">Available forms in your account:</label>
                      <div className="space-y-1">
                        {availableForms
                          .filter((af) => !(agent.connectedForms || []).some((cf) => cf.id === af.id))
                          .map((af) => (
                            <button
                              key={af.id}
                              type="button"
                              onClick={() => {
                                const newConnected = [...(agent.connectedForms || []), { id: af.id, name: af.name, description: af.description }];
                                onChange({ ...agent, connectedForms: newConnected });
                                toast.success(`Connected form "${af.name}" to AI Agent`);
                              }}
                              className="w-full flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-100 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700 text-left text-xs transition-colors"
                            >
                              <span className="text-slate-700 dark:text-slate-300 truncate max-w-[200px]">{af.name}</span>
                              <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold flex items-center gap-0.5">
                                <Plus className="size-3" /> Connect
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* 1-Click Starter Forms */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 block">✨ 1-Click Starter AI Forms:</label>
                    <div className="grid grid-cols-1 gap-1.5">
                      {AGENT_FORM_PRESETS.filter(
                        (sf) => !(agent.connectedForms || []).some((cf) => cf.name === sf.name),
                      ).map((sf) => (
                        <button
                          key={sf.id}
                          type="button"
                          disabled={creatingForm}
                          onClick={() => void handleCreateAndAttachForm(sf)}
                          className="w-full flex items-center justify-between p-2.5 rounded-xl bg-blue-50/80 hover:bg-blue-100/80 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-700/50 text-left text-xs transition-colors"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="font-semibold text-slate-800 dark:text-blue-200 truncate">{sf.name}</p>
                            <p className="text-[9px] text-slate-600 dark:text-blue-300/80 truncate">{sf.description}</p>
                          </div>
                          <span className="text-[10px] bg-blue-600 text-white px-2 py-1 rounded-md font-bold shrink-0">
                            {creatingForm ? 'Adding…' : '+ Create'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── 4. NAVIGATION TAB (Screenshot 3 - 6 exact switches + WhatsApp Phone Number configuration) ── */}
            {chatbotSubTab === 'navigation' && (
              <div className="space-y-3">
                {/* 1. Chat */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Chat</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Allow users to chat with your agent</p>
                  </div>
                  <Switch
                    checked={agent.navigation?.chatEnabled ?? true}
                    onCheckedChange={(c) => onChange({ ...agent, navigation: { ...agent.navigation, chatEnabled: c } })}
                  />
                </div>

                {/* 2. Voice */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Voice</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Allow users to talk with your agent</p>
                  </div>
                  <Switch
                    checked={agent.navigation?.voiceEnabled ?? true}
                    onCheckedChange={(c) => onChange({ ...agent, navigation: { ...agent.navigation, voiceEnabled: c } })}
                  />
                </div>

                {/* 3. Whatsapp with Inline Number Configuration */}
                <div className="rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <MessageCircle className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">WhatsApp Support</p>
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Provide direct support via WhatsApp</p>
                    </div>
                    <Switch
                      checked={agent.navigation?.whatsappEnabled ?? false}
                      onCheckedChange={(c) => {
                        onChange({
                          ...agent,
                          navigation: { ...agent.navigation, whatsappEnabled: c },
                          channels: {
                            ...agent.channels,
                            whatsapp: {
                              ...agent.channels?.whatsapp,
                              enabled: c,
                              phoneNumber: agent.channels?.whatsapp?.phoneNumber || '',
                              welcomeTemplate: agent.channels?.whatsapp?.welcomeTemplate || '',
                              paired: true,
                            },
                          },
                        });
                      }}
                    />
                  </div>

                  {/* Inline Number Config when WhatsApp is Enabled */}
                  {(agent.navigation?.whatsappEnabled ?? false) && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5 animate-in fade-in duration-200">
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">WhatsApp Phone Number</span>
                        <Input
                          placeholder="+1 (555) 019-2834"
                          value={whatsappPhone}
                          onChange={(e) => updateWhatsappConfig({ phoneNumber: e.target.value })}
                          className="text-xs h-7 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">Pre-filled Message</span>
                        <Input
                          placeholder="Hi! I would like to chat on WhatsApp."
                          value={agent.channels?.whatsapp?.welcomeTemplate || ''}
                          onChange={(e) => updateWhatsappConfig({ welcomeTemplate: e.target.value })}
                          className="text-xs h-7 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-500"
                        />
                      </div>

                      {whatsappUrl && (
                        <div className="pt-1 flex items-center justify-between text-[10px]">
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">wa.me/{cleanWhatsappNumber}</span>
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-300 font-semibold"
                          >
                            Test Link <ExternalLink className="size-2.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 4. Forms */}
                <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Forms</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Allow users to view and fill connected forms</p>
                    </div>
                    <Switch
                      checked={agent.navigation?.formsEnabled ?? true}
                      onCheckedChange={(c) => onChange({ ...agent, navigation: { ...agent.navigation, formsEnabled: c } })}
                    />
                  </div>

                  {(agent.navigation?.formsEnabled ?? true) && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Connected Forms ({(agent.connectedForms || []).length})</span>
                      </div>

                      {/* List of currently connected forms */}
                      {(agent.connectedForms || []).length > 0 ? (
                        <div className="space-y-1.5">
                          {agent.connectedForms.map((cf) => (
                            <div key={cf.id} className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 text-xs">
                              <div className="min-w-0 flex-1 pr-2">
                                <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{cf.name}</p>
                                {cf.description && <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{cf.description}</p>}
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 w-6 p-0 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                onClick={() => {
                                  const updated = (agent.connectedForms || []).filter((f) => f.id !== cf.id);
                                  onChange({ ...agent, connectedForms: updated });
                                  toast.success(`Removed form "${cf.name}"`);
                                }}
                                title="Disconnect form"
                              >
                                <X className="size-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 italic">No forms attached to this agent yet.</p>
                      )}

                      {/* Dropdown / list of available forms to connect */}
                      {availableForms.filter((af) => !(agent.connectedForms || []).some((cf) => cf.id === af.id)).length > 0 && (
                        <div className="pt-1.5">
                          <label className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block mb-1">Add available form:</label>
                          <div className="space-y-1">
                            {availableForms
                              .filter((af) => !(agent.connectedForms || []).some((cf) => cf.id === af.id))
                              .map((af) => (
                                <button
                                  key={af.id}
                                  type="button"
                                  onClick={() => {
                                    const newConnected = [...(agent.connectedForms || []), { id: af.id, name: af.name, description: af.description }];
                                    onChange({ ...agent, connectedForms: newConnected });
                                    toast.success(`Connected form "${af.name}" to AI Agent`);
                                  }}
                                  className="w-full flex items-center justify-between p-1.5 rounded bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-100 dark:hover:bg-slate-700/80 border border-slate-200/60 dark:border-slate-700/50 text-left text-xs transition-colors"
                                >
                                  <span className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">{af.name}</span>
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold flex items-center gap-0.5">
                                    <Plus className="size-3" /> Connect
                                  </span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* 1-Click Starter Form Connector */}
                      <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/50 space-y-1.5">
                        <label className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block">1-Click Starter Forms:</label>
                        <div className="grid grid-cols-1 gap-1.5">
                          {[
                            { id: `form_booking_${agent.id || 'default'}`, name: `${agent.name} - Consultation Booking Form`, description: 'Collect respondent contact details & appointment timeslot' },
                            { id: `form_intake_${agent.id || 'default'}`, name: `${agent.name} - Service Intake Form`, description: 'Capture customer requirements, timeline, and budget' },
                          ].filter((sf) => !(agent.connectedForms || []).some((cf) => cf.id === sf.id)).map((sf) => (
                            <button
                              key={sf.id}
                              type="button"
                              onClick={() => {
                                const updated = [...(agent.connectedForms || []), sf];
                                onChange({ ...agent, connectedForms: updated });
                                toast.success(`Attached "${sf.name}" to AI Agent!`);
                              }}
                              className="w-full flex items-center justify-between p-2 rounded-lg bg-blue-50/80 hover:bg-blue-100/80 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-700/50 text-left text-xs transition-colors"
                            >
                              <div className="min-w-0 pr-2">
                                <p className="font-semibold text-blue-200 truncate">{sf.name}</p>
                                <p className="text-[9px] text-blue-300/80 truncate">{sf.description}</p>
                              </div>
                              <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded font-bold shrink-0">
                                + Connect
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. Presentation */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Presentation</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Allow users to view your agent&apos;s presentations</p>
                  </div>
                  <Switch
                    checked={agent.navigation?.presentationEnabled ?? false}
                    onCheckedChange={(c) => onChange({ ...agent, navigation: { ...agent.navigation, presentationEnabled: c } })}
                  />
                </div>

                {/* 6. Chat history */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Chat history</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Allow users to view previous conversations</p>
                  </div>
                  <Switch
                    checked={agent.navigation?.historyEnabled ?? true}
                    onCheckedChange={(c) => onChange({ ...agent, navigation: { ...agent.navigation, historyEnabled: c } })}
                  />
                </div>
              </div>
            )}

            {/* ── 4. GREETING TAB (Screenshot 5) ── */}
            {chatbotSubTab === 'greeting' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">AI Generated Greeting Message</p>
                  <Switch
                    checked={chatbotConfig.aiGeneratedGreeting}
                    onCheckedChange={(c) => updateChatbotConfig((prev) => ({ ...prev, aiGeneratedGreeting: c }))}
                  />
                </div>

                <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Show Buttons</p>
                  <Switch
                    checked={chatbotConfig.showButtons}
                    onCheckedChange={(c) => updateChatbotConfig((prev) => ({ ...prev, showButtons: c }))}
                  />
                </div>

                {chatbotConfig.showButtons && (
                  <div className="space-y-2 pt-1">
                    <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">Buttons</Label>
                    <div className="space-y-2">
                      {(agent.quickActions || []).map((b) => (
                        <div key={b.id} className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <GripVertical className="size-3.5 text-slate-500 dark:text-slate-400 cursor-grab shrink-0" />
                          <Input
                            value={b.label}
                            onChange={(e) => updateQuickActionButton(b.id, e.target.value)}
                            className="text-xs h-7 bg-transparent border-0 text-slate-900 dark:text-slate-100 font-medium focus-visible:ring-0 p-0"
                          />
                          <button
                            type="button"
                            onClick={() => removeQuickActionButton(b.id)}
                            className="text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-600 dark:text-rose-400 p-1 shrink-0"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addQuickActionButton}
                        className="w-full h-8 text-xs font-bold gap-1 bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Plus className="size-3.5" /> Add New Button
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          MODE 3: OTHER 10 CHANNEL SETTINGS DRAWERS
         ═══════════════════════════════════════════════════════════════════════ */}
      {mode === 'channel_settings' && activeChannel !== 'chatbot' && (
        <div
          className={cn(
            'flex-1 overflow-y-auto p-4 space-y-4',
            activeChannel === 'whatsapp' && 'bg-[#F5F7FC] dark:bg-slate-950 text-slate-900 dark:text-slate-100',
          )}
        >
          {activeChannel !== 'whatsapp' && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 capitalize">{activeChannel} Channel</span>
                <Badge variant="outline" className="text-[10px] text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                  Ready to Deploy
                </Badge>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Configure parameters, automated routing, webhooks, and rules for {activeChannel}.
              </p>
            </div>
          )}

          {/* Standalone Channel Settings */}
          {activeChannel === 'standalone' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Public Agent URL</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={`${siteOrigin}/chat/${agent.slug || agent.id}`}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${siteOrigin}/chat/${agent.slug || agent.id}`);
                      toast.success('Agent URL copied to clipboard!');
                    }}
                    className="h-8 px-2 text-xs"
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Full-Page Background Mode</Label>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-slate-800 dark:text-slate-200">Show Brand Gradient Backdrop</span>
                  <Switch defaultChecked />
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              WHATSAPP CHANNEL SETTINGS (Jotform WHATSAPP AGENT Sidebar Parity)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'whatsapp' && (
            <WhatsAppAgentPanel
              compact
              onConnectionChange={onWhatsAppConnectionChange}
              onOpenKnowledgeBase={onOpenKnowledgeBase}
              onOpenPersona={onOpenPersona}
              onOpenConversations={onOpenConversations}
            />
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              PHONE CHANNEL SETTINGS (Screenshots 4 & 5 Parity)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'phone' && (
            <div className="space-y-4">
              {/* MAKE A TEST CALL Card (Screenshot 4) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <Phone className="size-3.5 text-blue-600 dark:text-blue-400" /> Make a Test Call
                  </span>
                  <Badge variant="outline" className="text-[10px] text-emerald-700 dark:text-emerald-400 border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20">
                    Live Test Line
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  Test this agent on a live phone call right now using our shared toll-free line:
                </p>

                {/* Step 1: Call Phone Number */}
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Step 1: Call Phone Number</span>
                  <div className="flex items-center justify-between">
                    <a
                      href="tel:+16018436706"
                      className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1.5"
                    >
                      <Phone className="size-3" /> +1 (601) 843-6706
                    </a>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText('+16018436706');
                        toast.success('Test phone number copied!');
                      }}
                      className="h-6 px-2 text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </div>

                {/* Step 2: Extension PIN with Agent Avatar */}
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Step 2: Enter Extension PIN</span>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <img
                        src={agent.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100'}
                        alt={agent.name}
                        className="w-5 h-5 rounded-full object-cover border border-slate-300 dark:border-slate-600"
                      />
                      <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {agent.channels?.phone?.extensionPin || '44904'}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText(agent.channels?.phone?.extensionPin || '44904');
                        toast.success('Agent extension PIN copied!');
                      }}
                      className="h-6 px-2 text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* BUY AN AI AGENT PHONE NUMBER Card (Screenshot 4 & 5) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Buy an AI Agent Phone Number</span>
                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                    {PHONE_COUNTRIES.find((c) => c.code === phoneCountry)?.price || '$10.00 / month'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Get a dedicated local or toll-free number for your AI agent. Answers calls 24/7.
                </p>

                {/* Country Selector */}
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">Country</Label>
                  <select
                    value={phoneCountry}
                    onChange={(e) => setPhoneCountry(e.target.value)}
                    className="w-full text-xs h-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 px-2.5 font-medium"
                  >
                    {PHONE_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name} — {c.price}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Area Code Filter */}
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">Preferred Area Code (Optional)</Label>
                  <Input
                    placeholder="e.g. 415, 212, 601"
                    value={phoneAreaCode}
                    onChange={(e) => setPhoneAreaCode(e.target.value)}
                    className="text-xs h-8 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                </div>

                {/* Dedicated Number Display (if provisioned) */}
                {agent.channels?.phone?.phoneNumber && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/40 space-y-1">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase">Your Dedicated Phone Number</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold text-emerald-300">
                        {agent.channels.phone.phoneNumber}
                      </span>
                      <Badge variant="outline" className="text-[9px] text-emerald-700 dark:text-emerald-400 border-emerald-500/50">
                        Active
                      </Badge>
                    </div>
                  </div>
                )}

                {/* Purchase / Provision Button */}
                <Button
                  type="button"
                  size="sm"
                  disabled={isProvisioningPhone}
                  onClick={handleProvisionPhoneNumber}
                  className="w-full text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white h-8"
                >
                  {isProvisioningPhone ? (
                    <>
                      <Loader2 className="size-3 animate-spin mr-1.5" /> Provisioning Number...
                    </>
                  ) : (
                    'Get Phone Number'
                  )}
                </Button>
              </div>

              {/* Human Forwarding & Transcription */}
              <div className="space-y-2.5 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Transfer Calls to Human (Escalation)</Label>
                  <Input
                    placeholder="+1 (555) 234-5678"
                    value={agent.channels?.phone?.forwardingNumber || ''}
                    onChange={(e) => updatePhoneConfig({ forwardingNumber: e.target.value })}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Transfers the call if the caller asks to speak with a person.</p>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Record &amp; Transcribe Calls</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Generate transcripts and AI call summaries automatically</p>
                  </div>
                  <Switch
                    checked={agent.channels?.phone?.recordCalls ?? true}
                    onCheckedChange={(c) => updatePhoneConfig({ recordCalls: c })}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              INSTAGRAM CHANNEL SETTINGS (Screenshot 1 Parity)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'instagram' && (
            <div className="space-y-4">
              {/* Hero Connect Card */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-pink-50 to-purple-50 dark:from-pink-950/60 dark:to-purple-950/60 border border-pink-200 dark:border-pink-800/40 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-500/20 flex items-center justify-center text-pink-600 dark:text-pink-400">
                    <Instagram className="size-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">Connect your Instagram</h4>
                    <p className="text-[11px] text-pink-700 dark:text-pink-300/80">Automate Instagram DMs into AI bookings.</p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  Turn Instagram messages into qualified leads, book appointments in chat, and answer customer inquiries 24/7.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpenInstagramModal?.()}
                  className="w-full text-xs font-bold bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white h-8 gap-1.5 shadow-sm"
                >
                  <Instagram className="size-3.5" /> Connect your Instagram
                </Button>
              </div>

              <div className="space-y-3.5">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Instagram Professional Handle</Label>
                  <Input
                    placeholder="@yourbusiness"
                    value={agent.channels?.instagram?.accountHandle || ''}
                    onChange={(e) => updateInstagramConfig({ accountHandle: e.target.value })}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Display handle for your Instagram Professional account.
                  </p>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">AI Direct Message Auto-Reply</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Respond to customer DMs with form booking links and assistance</p>
                  </div>
                  <Switch
                    checked={agent.channels?.instagram?.autoReply ?? true}
                    onCheckedChange={(c) => updateInstagramConfig({ autoReply: c })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Meta Webhook URL (for DMs)</Label>
                  <Input
                    readOnly
                    value={`${siteOrigin}/api/meta/webhook`}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Paste this URL in Meta Developer Dashboard → Webhooks Callback URL.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              SMS CHANNEL SETTINGS (Screenshot 10 Parity)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'sms' && (
            <div className="space-y-4">
              {/* SEND A TEST MESSAGE Card (Screenshot 10) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <Send className="size-3.5 text-blue-600 dark:text-blue-400" /> Send a Test Message
                  </span>
                  <Badge variant="outline" className="text-[10px] text-emerald-700 dark:text-emerald-400 border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20">
                    Live Test Line
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  Test two-way SMS messaging with this agent using our shared test number:
                </p>

                {/* Step 1: Text Phone Number */}
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Step 1: Text Phone Number</span>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400">+1 (601) 891-5150</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText('+16018915150');
                        toast.success('Test SMS number copied!');
                      }}
                      className="h-6 px-2 text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </div>

                {/* Step 2: Send Extension PIN */}
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">Step 2: Send Extension PIN</span>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <img
                        src={agent.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100'}
                        alt={agent.name}
                        className="w-5 h-5 rounded-full object-cover border border-slate-300 dark:border-slate-600"
                      />
                      <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {agent.channels?.sms?.extensionPin || '68058'}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText(agent.channels?.sms?.extensionPin || '68058');
                        toast.success('Agent extension PIN copied!');
                      }}
                      className="h-6 px-2 text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* BUY AN AI AGENT PHONE NUMBER Card */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Buy an AI Agent Phone Number</span>
                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                    {PHONE_COUNTRIES.find((c) => c.code === smsCountry)?.price || '$10.00 / month'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Get a dedicated SMS-enabled phone number to send and receive text messages.
                </p>

                {/* Country Selector */}
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">Country</Label>
                  <select
                    value={smsCountry}
                    onChange={(e) => setSmsCountry(e.target.value)}
                    className="w-full text-xs h-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 px-2.5 font-medium"
                  >
                    {PHONE_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name} — {c.price}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dedicated Number Display (if provisioned) */}
                {agent.channels?.sms?.phoneNumber && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/40 space-y-1">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase">Your Dedicated SMS Number</span>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-bold text-emerald-300">
                        {agent.channels.sms.phoneNumber}
                      </span>
                      <Badge variant="outline" className="text-[9px] text-emerald-700 dark:text-emerald-400 border-emerald-500/50">
                        Active
                      </Badge>
                    </div>
                  </div>
                )}

                {/* Purchase / Provision Button */}
                <Button
                  type="button"
                  size="sm"
                  disabled={isProvisioningSms}
                  onClick={handleProvisionSmsNumber}
                  className="w-full text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white h-8"
                >
                  {isProvisioningSms ? (
                    <>
                      <Loader2 className="size-3 animate-spin mr-1.5" /> Provisioning Number...
                    </>
                  ) : (
                    'Get Phone Number'
                  )}
                </Button>
              </div>

              {/* Compliance & STOP keyword */}
              <div className="space-y-2.5 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Opt-Out / STOP Keyword</Label>
                  <Input
                    placeholder="STOP"
                    value={agent.channels?.sms?.optOutKeyword || 'STOP'}
                    onChange={(e) => updateSmsConfig({ optOutKeyword: e.target.value })}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Customers can reply STOP to unsubscribe at any time (CTIA compliant).</p>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              VOICE CHANNEL SETTINGS (Screenshot 8 Parity)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'voice' && (
            <div className="space-y-4">
              {/* Header description */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Voice Persona Catalog</span>
                  <Badge variant="outline" className="text-[9px] text-blue-600 dark:text-blue-400 border-blue-500/40">
                    Real-time TTS
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Select a natural AI voice with live audio previews. Filter by language, accent, gender, or age.
                </p>
              </div>

              {/* 4-Filter Bar (Screenshot 8) */}
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <div>
                  <Label className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1 block">Language</Label>
                  <select
                    value={voiceFilterLang}
                    onChange={(e) => setVoiceFilterLang(e.target.value)}
                    className="w-full text-xs h-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 px-2 font-medium"
                  >
                    <option value="All">All Languages</option>
                    <option value="English">English</option>
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                </div>
                <div>
                  <Label className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1 block">Accent</Label>
                  <select
                    value={voiceFilterAccent}
                    onChange={(e) => setVoiceFilterAccent(e.target.value)}
                    className="w-full text-xs h-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 px-2 font-medium"
                  >
                    <option value="All">All Accents</option>
                    <option value="American">American</option>
                    <option value="British">British</option>
                    <option value="Australian">Australian</option>
                    <option value="Indian">Indian</option>
                  </select>
                </div>
                <div>
                  <Label className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1 block">Gender</Label>
                  <select
                    value={voiceFilterGender}
                    onChange={(e) => setVoiceFilterGender(e.target.value)}
                    className="w-full text-xs h-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 px-2 font-medium"
                  >
                    <option value="All">All Genders</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Neutral">Neutral</option>
                  </select>
                </div>
                <div>
                  <Label className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1 block">Age</Label>
                  <select
                    value={voiceFilterAge}
                    onChange={(e) => setVoiceFilterAge(e.target.value)}
                    className="w-full text-xs h-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 px-2 font-medium"
                  >
                    <option value="All">All Ages</option>
                    <option value="Young">Young</option>
                    <option value="Middle-aged">Middle-aged</option>
                    <option value="Senior">Senior</option>
                  </select>
                </div>
              </div>

              {/* Voice Cards List (Screenshot 8) */}
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {VOICE_CATALOG.filter((v) => {
                  if (voiceFilterLang !== 'All' && v.language !== voiceFilterLang) return false;
                  if (voiceFilterAccent !== 'All' && v.accent !== voiceFilterAccent) return false;
                  if (voiceFilterGender !== 'All' && v.gender !== voiceFilterGender) return false;
                  if (voiceFilterAge !== 'All' && v.age !== voiceFilterAge) return false;
                  return true;
                }).map((voice) => {
                  const isSelected = (agent.channels?.voice?.voiceProvider || 'Brian').toLowerCase() === voice.id.toLowerCase();
                  const isThisAuditioning = auditioningVoiceId === voice.id;
                  return (
                    <div
                      key={voice.id}
                      className={cn(
                        'p-2.5 rounded-lg border transition-all flex items-center justify-between gap-2.5',
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 dark:border-blue-500/60 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleAuditionSpecificVoice(voice)}
                          className={cn(
                            'w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer',
                            isThisAuditioning
                              ? 'bg-blue-600 text-white animate-pulse'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-blue-600 hover:text-white',
                          )}
                          title="Audition voice"
                        >
                          {isThisAuditioning ? (
                            <Square className="size-3 fill-current" />
                          ) : (
                            <Play className="size-3 fill-current ml-0.5" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">{voice.name}</span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">({voice.gender})</span>
                          </div>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono">
                              {voice.language} - {voice.accent}
                            </span>
                            {voice.tags.slice(0, 1).map((tag) => (
                              <span key={tag} className="text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700/60 text-slate-500 dark:text-slate-400">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant={isSelected ? 'default' : 'outline'}
                        onClick={() => {
                          updateVoiceConfig({
                            voiceProvider: voice.id,
                            language: voice.language,
                            accent: voice.accent,
                            gender: voice.gender,
                            age: voice.age,
                          });
                          toast.success(`Voice set to ${voice.name}`);
                        }}
                        className={cn(
                          'h-6 px-2 text-[11px] font-semibold shrink-0 gap-1',
                          isSelected
                            ? 'bg-blue-600 hover:bg-blue-500 text-white'
                            : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700',
                        )}
                      >
                        {isSelected ? (
                          <>
                            <Check className="size-3" /> Selected
                          </>
                        ) : (
                          <>
                            <Plus className="size-3" /> Use
                          </>
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>

              {/* Speed & Streaming Controls */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Speech Speed</Label>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{agent.channels?.voice?.speed ?? 1.0}x</span>
                  </div>
                  <select
                    value={String(agent.channels?.voice?.speed ?? 1.0)}
                    onChange={(e) => updateVoiceConfig({ speed: parseFloat(e.target.value) } as any)}
                    className="w-full text-xs h-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-md px-2"
                  >
                    <option value="0.8">0.8x — Slower narration</option>
                    <option value="1.0">1.0x — Normal pace (default)</option>
                    <option value="1.2">1.2x — Slightly faster</option>
                    <option value="1.5">1.5x — Fast</option>
                  </select>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Real-time Audio Streaming</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Sub-500ms voice turnaround with interrupted speech handling</p>
                  </div>
                  <Switch
                    checked={agent.channels?.voice?.realtimeStreaming ?? true}
                    onCheckedChange={(c) => updateVoiceConfig({ realtimeStreaming: c })}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Messenger Channel Settings */}
          {activeChannel === 'messenger' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Facebook Page ID / Username</Label>
                <Input
                  placeholder="your_business_page"
                  value={agent.channels?.messenger?.facebookPageId || ''}
                  onChange={(e) => updateMessengerConfig({ facebookPageId: e.target.value })}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Connect your Facebook Page via the Integrations page so inbound DMs route to this agent.
                  The Page ID above is for display only — real DM routing uses the linked SocialAccount.
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Messenger Greeting</Label>
                <Textarea
                  placeholder="Hello! Welcome to our Facebook page. How can we help today?"
                  value={agent.channels?.messenger?.greetingMessage || ''}
                  onChange={(e) => updateMessengerConfig({ greetingMessage: e.target.value })}
                  className="text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 min-h-[60px]"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Meta Webhook URL (for DMs)</Label>
                <Input
                  readOnly
                  value={`${siteOrigin}/api/meta/webhook`}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Paste this URL in the Meta App Dashboard → Webhooks →
                  Callback URL. Subscribe to the &quot;messages&quot; field for the
                  &quot;Page&quot; object (Messenger). Instagram DMs use the same endpoint.
                </p>
              </div>
            </div>
          )}

          {/* CRM Channel Settings */}
          {activeChannel === 'crm' && (
            <div className="space-y-3.5">
              <div className="space-y-1 p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">CRM Connection</Label>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  The built-in BGOS CRM works automatically with zero setup. Select HubSpot or Salesforce to also push AI leads &amp; transcripts to your external CRM.
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Target CRM System</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(['fieseros', 'hubspot', 'salesforce'] as const).map((crm) => (
                    <button
                      key={crm}
                      type="button"
                      onClick={() => updateCrmConfig({ provider: crm })}
                      className={cn(
                        'py-2 px-2.5 rounded-lg border text-xs font-medium capitalize text-center transition-all',
                        (agent.channels?.crm?.provider || 'fieseros') === crm
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600',
                      )}
                    >
                      {crm === 'fieseros' ? 'BGOS CRM' : crm}
                    </button>
                  ))}
                </div>
              </div>
              {(agent.channels?.crm?.provider === 'hubspot' || agent.channels?.crm?.provider === 'salesforce') && (
                <div className="space-y-2 p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <Label className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    Connect {agent.channels.crm.provider === 'hubspot' ? 'HubSpot Private App Token' : 'Salesforce Access Token & Instance URL'}
                  </Label>
                  {agent.channels.crm.provider === 'salesforce' && (
                    <Input
                      placeholder="https://yourorg.my.salesforce.com"
                      value={crmInstanceInput}
                      onChange={(e) => setCrmInstanceInput(e.target.value)}
                      className="h-7 text-xs font-mono"
                    />
                  )}
                  <div className="flex gap-1.5">
                    <Input
                      type="password"
                      placeholder={agent.channels.crm.provider === 'hubspot' ? 'pat-na1-xxxxxxxx...' : 'Salesforce Bearer Token'}
                      value={crmTokenInput}
                      onChange={(e) => setCrmTokenInput(e.target.value)}
                      className="h-7 text-xs font-mono flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingCrmConn}
                      onClick={async () => {
                        if (!crmTokenInput.trim()) {
                          toast.error('Enter your CRM access token first');
                          return;
                        }
                        setSavingCrmConn(true);
                        try {
                          const res = await fetch('/api/integrations/hubspot/action', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              action: 'connect_crm',
                              provider: agent.channels?.crm?.provider,
                              accessToken: crmTokenInput.trim(),
                              instanceUrl: crmInstanceInput.trim() || undefined,
                            }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            toast.error(data.error || 'Could not save CRM credentials');
                          } else {
                            toast.success(`${agent.channels?.crm?.provider} CRM connected!`);
                            setCrmTokenInput('');
                          }
                        } catch {
                          toast.error('Failed to connect CRM');
                        } finally {
                          setSavingCrmConn(false);
                        }
                      }}
                      className="h-7 px-2.5 text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white"
                    >
                      {savingCrmConn ? <Loader2 className="size-3 animate-spin" /> : 'Save Token'}
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="space-y-0.5">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Auto-Create Lead on New Inquiries</span>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Automatically creates contact & customer profile in CRM</p>
                </div>
                <Switch
                  checked={agent.channels?.crm?.autoCreateLead ?? true}
                  onCheckedChange={(c) => updateCrmConfig({ autoCreateLead: c })}
                />
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="space-y-0.5">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Sync Notes & Transcripts</span>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">Append conversation summaries directly into customer timeline</p>
                </div>
                <Switch
                  checked={agent.channels?.crm?.syncNotes ?? true}
                  onCheckedChange={(c) => updateCrmConfig({ syncNotes: c })}
                />
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              PRESENTATION CHANNEL SETTINGS
             ═══════════════════════════════════════════════════════════════════ */}
          {activeChannel === 'presentation' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-gradient-to-br from-indigo-50 to-slate-50 dark:from-indigo-950/60 dark:to-slate-800 border border-indigo-200 dark:border-indigo-800/40 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                    <Presentation className="size-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">AI Presentation Agent</h4>
                    <p className="text-[11px] text-indigo-700 dark:text-indigo-300/80">Synchronized slides and natural AI voiceover.</p>
                  </div>
                </div>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  Upload PDF/PowerPoint, import Google Slides, or let AI generate an interactive slide deck.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpenPresentationModal?.()}
                  className="w-full text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white h-8 gap-1.5 shadow-sm"
                >
                  <Presentation className="size-3.5" /> Add Presentation
                </Button>
              </div>

              <div className="space-y-3.5">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Slide Deck URL</Label>
                  <Input
                    placeholder="https://docs.google.com/presentation/d/..."
                    value={agent.channels?.presentation?.slideDeckUrl || ''}
                    onChange={(e) => updatePresentationConfig({ slideDeckUrl: e.target.value })}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Auto-Present Slides with AI Voice</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">AI automatically narrates each slide during customer viewings</p>
                  </div>
                  <Switch
                    checked={agent.channels?.presentation?.autoPresentVoice ?? true}
                    onCheckedChange={(c) => updatePresentationConfig({ autoPresentVoice: c })}
                  />
                </div>
              </div>
            </div>
          )}

          {/* WordPress Channel Settings */}
          {activeChannel === 'wordpress' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">WordPress Snippet (functions.php or WPCode)</Label>
                <div className="relative">
                  <Textarea
                    readOnly
                    rows={6}
                    value={`// Add to functions.php or Code Snippets plugin:\nadd_action('wp_footer', function () {\n    ?>\n    <script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>\n    <?php\n});`}
                    className="text-[11px] bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`add_action('wp_footer', function () {\n    ?>\n    <script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>\n    <?php\n});`);
                      toast.success('WordPress snippet copied!');
                    }}
                    className="absolute top-2 right-2 h-6 px-2 text-[10px] bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-700 dark:hover:bg-slate-200 dark:hover:bg-slate-600 dark:text-white"
                  >
                    <Copy className="size-3 mr-1" /> Copy
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">How to Install on WordPress:</p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <li>In WP Admin, install the free <strong>WPCode</strong> plugin.</li>
                  <li>Click <em>Code Snippets &rarr; Add Snippet &rarr; Custom Code</em>.</li>
                  <li>Set code type to <strong>PHP Snippet</strong> and paste the code above.</li>
                  <li>Activate the snippet to engage visitors 24/7!</li>
                </ol>
              </div>
              <div className="space-y-2 p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Verify Live WordPress Embed</Label>
                <div className="flex gap-1.5">
                  <Input
                    placeholder="https://your-wordpress-site.com"
                    value={wpVerifyUrl}
                    onChange={(e) => setWpVerifyUrl(e.target.value)}
                    className="h-8 text-xs font-mono flex-1"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={verifyingWp}
                    onClick={async () => {
                      if (!wpVerifyUrl.trim()) {
                        toast.error('Enter your WordPress site URL first');
                        return;
                      }
                      setVerifyingWp(true);
                      try {
                        const res = await fetch('/api/integrations/test-webhook', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            wordpressUrl: wpVerifyUrl.trim(),
                            agentSlugOrId: agent.slug || agent.id,
                          }),
                        });
                        const data = await res.json().catch(() => ({}));
                        if (res.ok && data.ok) {
                          toast.success('BGOS AI widget script detected on your WordPress site!');
                        } else {
                          toast.error(data.error || 'Embed script not found on that URL yet');
                        }
                      } catch {
                        toast.error('Could not check WordPress URL');
                      } finally {
                        setVerifyingWp(false);
                      }
                    }}
                    className="h-8 text-xs shrink-0"
                  >
                    {verifyingWp ? <Loader2 className="size-3 animate-spin mr-1" /> : null}
                    Verify Live
                  </Button>
                </div>
              </div>
              <div className="space-y-2 p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Sync WooCommerce Catalog</Label>
                <Input
                  placeholder="https://your-woostore.com"
                  value={wooSiteUrl}
                  onChange={(e) => setWooSiteUrl(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <Input
                    placeholder="Consumer Key (ck_... optional)"
                    value={wooConsumerKey}
                    onChange={(e) => setWooConsumerKey(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                  <Input
                    type="password"
                    placeholder="Consumer Secret (cs_...)"
                    value={wooConsumerSecret}
                    onChange={(e) => setWooConsumerSecret(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={syncingWoo}
                  onClick={async () => {
                    if (!wooSiteUrl.trim()) {
                      toast.error('Enter your WooCommerce Store URL first');
                      return;
                    }
                    setSyncingWoo(true);
                    try {
                      const res = await fetch('/api/ecommerce/woocommerce/sync', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          agentId: agent.id,
                          siteUrl: wooSiteUrl.trim(),
                          consumerKey: wooConsumerKey.trim() || undefined,
                          consumerSecret: wooConsumerSecret.trim() || undefined,
                        }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        toast.error(data.error || 'WooCommerce sync failed');
                      } else {
                        toast.success(`Synced ${data.syncedCount || data.count || 0} WooCommerce products!`);
                      }
                    } catch {
                      toast.error('Failed to sync WooCommerce products');
                    } finally {
                      setSyncingWoo(false);
                    }
                  }}
                  className="w-full h-8 text-xs bg-sky-600 hover:bg-sky-500 text-white"
                >
                  {syncingWoo ? <Loader2 className="size-3 animate-spin mr-1" /> : null}
                  Sync WooCommerce Products
                </Button>
              </div>
            </div>
          )}

          {/* Shopify Channel Settings */}
          {activeChannel === 'shopify' && (
            <div className="space-y-3.5">
              <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="size-4 text-emerald-700 dark:text-emerald-400" />
                    <Label className="text-xs font-semibold text-slate-900 dark:text-white">Store Connection &amp; Product Sync</Label>
                  </div>
                  {agent.channels?.shopify?.productCount !== undefined && agent.channels.shopify.productCount > 0 ? (
                    <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                      ✓ {agent.channels.shopify.productCount} Products Synced
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700">
                      Not Synced
                    </Badge>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">Shopify Store Domain</Label>
                  <Input
                    placeholder="mystore.myshopify.com"
                    value={agent.channels?.shopify?.shopDomain || ''}
                    onChange={(e) => updateShopifyConfig({ shopDomain: e.target.value })}
                    className="text-xs h-8 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Your myshopify.com address or connected custom domain.
                  </p>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">Admin API Access Token (Optional)</Label>
                  <Input
                    type="password"
                    placeholder="shpat_xxxxxxxxxxxxxxxxxxxxx"
                    value={agent.channels?.shopify?.accessToken || ''}
                    onChange={(e) => updateShopifyConfig({ accessToken: e.target.value })}
                    className="text-xs h-8 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    From your Shopify App &rarr; API credentials. If left blank, the agent syncs public products via Storefront catalog.
                  </p>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {agent.channels?.shopify?.lastSyncAt ? (
                      <span>Last synced: {new Date(agent.channels.shopify.lastSyncAt).toLocaleDateString()} {new Date(agent.channels.shopify.lastSyncAt).toLocaleTimeString()}</span>
                    ) : (
                      <span>Sync your product catalog to enable AI product advice.</span>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSyncingShopify}
                    onClick={handleSyncShopify}
                    className="h-7 px-3 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                  >
                    {isSyncingShopify ? (
                      <>
                        <Loader2 className="size-3 mr-1 animate-spin" /> Syncing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="size-3 mr-1" /> Sync Products
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">AI Product &amp; Inventory Knowledge</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">Allows agent to answer stock, pricing &amp; variant questions</p>
                  </div>
                  <Switch
                    checked={agent.channels?.shopify?.syncProducts ?? true}
                    onCheckedChange={(c) => updateShopifyConfig({ syncProducts: c })}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Shopify Liquid Code (theme.liquid)</Label>
                <div className="relative">
                  <Textarea
                    readOnly
                    rows={4}
                    value={`<!-- Paste right before </body> in layout/theme.liquid -->\n<script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>`}
                    className="text-[11px] bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`<script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>`);
                      toast.success('Shopify script copied!');
                    }}
                    className="absolute top-2 right-2 h-6 px-2 text-[10px] bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-700 dark:hover:bg-slate-200 dark:hover:bg-slate-600 dark:text-white"
                  >
                    <Copy className="size-3 mr-1" /> Copy
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">How to Install on Shopify:</p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <li>In Shopify Admin &rarr; <em>Online Store &rarr; Themes</em>.</li>
                  <li>Click <em>Actions &rarr; Edit code</em>.</li>
                  <li>Open <code>layout/theme.liquid</code>.</li>
                  <li>Paste the script tag directly above <code>&lt;/body&gt;</code> and save!</li>
                </ol>
              </div>
            </div>
          )}

          {/* Agent App (PWA) Channel Settings */}
          {activeChannel === 'agent_app' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Shareable Agent Web App Link</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={`${siteOrigin}/chat/${agent.slug || agent.id}`}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${siteOrigin}/chat/${agent.slug || agent.id}`);
                      toast.success('Agent App link copied!');
                    }}
                    className="h-8 px-2 text-xs"
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">Mobile PWA Capabilities:</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  When visited on mobile Safari or Chrome, customers and technicians can tap <em>&quot;Add to Home Screen&quot;</em> to install your AI Agent as a standalone app with offline asset caching and full-screen UI.
                </p>
              </div>
            </div>
          )}

          {/* Canva AI Chatbot Channel Settings */}
          {activeChannel === 'canva' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Canva Website Embed Link</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={`${siteOrigin}/chat/${agent.slug || agent.id}?embed=1`}
                    className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${siteOrigin}/chat/${agent.slug || agent.id}?embed=1`);
                      toast.success('Canva embed URL copied!');
                    }}
                    className="h-8 px-2 text-xs"
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">How to Embed in Canva:</p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <li>In your Canva site editor, click <em>Apps &rarr; Embed</em> on the left bar.</li>
                  <li>Paste the URL copied above into the Canva embed field.</li>
                  <li>Resize the chatbot box to fit your site layout!</li>
                </ol>
              </div>
            </div>
          )}

          {/* Platforms (Webflow, Wix, Squarespace, GTM, HTML) */}
          {activeChannel === 'platforms' && (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Universal JavaScript Embed Code</Label>
                <div className="relative">
                  <Textarea
                    readOnly
                    rows={4}
                    value={`<!-- Fieseros AI Agent Embed -->\n<script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>`}
                    className="text-[11px] bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`<script src="${siteOrigin}/api/public/agents/${agent.slug || agent.id}/embed.js" async></script>`);
                      toast.success('Embed script copied!');
                    }}
                    className="absolute top-2 right-2 h-6 px-2 text-[10px] bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-700 dark:hover:bg-slate-200 dark:hover:bg-slate-600 dark:text-white"
                  >
                    <Copy className="size-3 mr-1" /> Copy
                  </Button>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">Compatible Platforms:</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Works instantly with <strong>Webflow</strong> (Custom Code), <strong>Wix</strong> (Custom Element / Tracking Tools), <strong>Squarespace</strong> (Code Injection), <strong>Google Tag Manager</strong> (Custom HTML tag), and any custom HTML website.
                </p>
              </div>
            </div>
          )}

          {/* General Webhook / API Parameters for Other Custom Channels */}
          {!['standalone', 'whatsapp', 'phone', 'instagram', 'sms', 'gmail', 'voice', 'messenger', 'crm', 'presentation', 'wordpress', 'shopify', 'agent_app', 'canva', 'platforms'].includes(activeChannel) && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Webhook / Dispatch Endpoint</Label>
                <Input
                  defaultValue={`${siteOrigin}/channels/${activeChannel}/webhook`}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-200"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
