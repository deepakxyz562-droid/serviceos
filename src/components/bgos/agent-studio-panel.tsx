'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  BookOpen,
  FileText,
  Globe,
  HelpCircle,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';

type AgentTone = 'friendly' | 'professional' | 'casual' | 'concise';
type ResponseLength = 'minimal' | 'short' | 'long' | 'chatty';
type KnowledgeSourceType = 'text' | 'file' | 'link' | 'qa';

interface AgentPersona {
  name: string;
  role: string;
  language: string;
  tone: AgentTone;
  responseLength: ResponseLength;
  guidelines: string[];
}

interface KnowledgeItem {
  id: string;
  sourceType: KnowledgeSourceType;
  title: string;
  content: string;
  question?: string | null;
  url?: string | null;
  enabled: boolean;
}

const ROLE_PRESETS = [
  'Customer Support Agent',
  'Sales & Booking Assistant',
  'Clinic / Salon Receptionist',
];

export function BgosAgentStudioPanel() {
  const [section, setSection] = useState<'persona' | 'knowledge'>('persona');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [testMode, setTestMode] = useState(false);
  const [persona, setPersona] = useState<AgentPersona>({
    name: 'BGOS Assistant',
    role: 'Customer Support & Booking Agent',
    language: 'English',
    tone: 'friendly',
    responseLength: 'short',
    guidelines: [],
  });
  const [newGuideline, setNewGuideline] = useState('');

  const [knowledge, setKnowledge] = useState<KnowledgeItem[]>([]);
  const [kbSourceType, setKbSourceType] = useState<KnowledgeSourceType>('text');
  const [kbTitle, setKbTitle] = useState('');
  const [kbQuestion, setKbQuestion] = useState('');
  const [kbUrl, setKbUrl] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [addingKb, setAddingKb] = useState(false);

  const loadStudio = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/bgos/agent-studio');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.persona) setPersona(data.persona);
      if (Array.isArray(data?.knowledge)) setKnowledge(data.knowledge);
      setTestMode(Boolean(data?.testMode));
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const handleSavePersona = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/bgos/agent-studio', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ persona, testMode }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save AI Persona');
      }
      toast.success('AI Persona & guidelines saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save AI Persona');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTestMode = async (next: boolean) => {
    setTestMode(next);
    await authFetch('/api/bgos/agent-studio', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ testMode: next }),
    }).catch(() => {});
  };

  const handleAddKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingKb(true);
    try {
      const res = await authFetch('/api/bgos/agent-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: kbSourceType,
          title: kbTitle.trim(),
          question: kbQuestion.trim() || undefined,
          url: kbUrl.trim() || undefined,
          content: kbContent.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add knowledge item');
      setKbTitle('');
      setKbQuestion('');
      setKbUrl('');
      setKbContent('');
      toast.success('Knowledge source added');
      await loadStudio();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add knowledge');
    } finally {
      setAddingKb(false);
    }
  };

  const handleDeleteKnowledge = async (id: string) => {
    const res = await authFetch(`/api/bgos/agent-studio?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setKnowledge((prev) => prev.filter((k) => k.id !== id));
      toast.success('Knowledge item removed');
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading AI Agent Studio...
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              AI Agent Studio (Train Persona &amp; Knowledge Base)
            </h3>
            <p className="text-xs text-slate-500">
              Applies to both your WhatsApp AI Agent and Public Business Chat Widget
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
          <span>Test Mode</span>
          <input
            type="checkbox"
            checked={testMode}
            onChange={(e) => void handleToggleTestMode(e.target.checked)}
            className="h-4 w-4 accent-emerald-600 rounded"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Left Sidebar */}
        <div className="md:col-span-3 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 p-3 space-y-1">
          <button
            type="button"
            onClick={() => setSection('persona')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition ${
              section === 'persona'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Bot className="h-4 w-4" />
            <div>
              <div>AI Persona</div>
              <div className={`text-[11px] font-normal ${section === 'persona' ? 'text-emerald-100' : 'text-slate-500'}`}>
                Name, tone &amp; guidelines
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('knowledge')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition ${
              section === 'knowledge'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <div>
              <div>Knowledge Base ({knowledge.length})</div>
              <div className={`text-[11px] font-normal ${section === 'knowledge' ? 'text-emerald-100' : 'text-slate-500'}`}>
                Text, PDF, links &amp; Q&amp;A
              </div>
            </div>
          </button>
        </div>

        {/* Main Content */}
        <div className="md:col-span-9 p-5">
          {section === 'persona' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Agent Name
                  </label>
                  <input
                    value={persona.name}
                    onChange={(e) => setPersona((p) => ({ ...p, name: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Default Language
                  </label>
                  <input
                    value={persona.language}
                    onChange={(e) => setPersona((p) => ({ ...p, language: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Agent Role
                </label>
                <input
                  value={persona.role}
                  onChange={(e) => setPersona((p) => ({ ...p, role: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPersona((p) => ({ ...p, role: preset }))}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                        persona.role === preset
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tone of Voice
                  </label>
                  <select
                    value={persona.tone}
                    onChange={(e) => setPersona((p) => ({ ...p, tone: e.target.value as AgentTone }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="friendly">Friendly</option>
                    <option value="professional">Professional</option>
                    <option value="casual">Casual</option>
                    <option value="concise">Concise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Chat Response Length
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['minimal', 'short', 'long', 'chatty'] as const).map((len) => (
                      <button
                        key={len}
                        type="button"
                        onClick={() => setPersona((p) => ({ ...p, responseLength: len }))}
                        className={`py-2 rounded-lg text-xs font-semibold capitalize border ${
                          persona.responseLength === len
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        {len}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Chat Guidelines
                </label>
                <div className="space-y-2">
                  {persona.guidelines.map((g, idx) => (
                    <div
                      key={`${idx}_${g.slice(0, 10)}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                    >
                      <span>{g}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPersona((p) => ({
                            ...p,
                            guidelines: p.guidelines.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-red-500 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input
                      value={newGuideline}
                      onChange={(e) => setNewGuideline(e.target.value)}
                      placeholder="Add rule (e.g., Always share booking link for demos)"
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newGuideline.trim();
                        if (!clean) return;
                        setPersona((p) => ({ ...p, guidelines: [...p.guidelines, clean] }));
                        setNewGuideline('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => void handleSavePersona()}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Save AI Persona
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleAddKnowledge(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
                <div className="flex flex-wrap gap-2">
                  {([
                    { key: 'text', label: 'Knowledge Text', icon: FileText },
                    { key: 'file', label: 'File / PDF URL', icon: BookOpen },
                    { key: 'link', label: 'Website Link', icon: Globe },
                    { key: 'qa', label: 'Q & A Pair', icon: HelpCircle },
                  ] as const).map((src) => {
                    const Icon = src.icon;
                    return (
                      <button
                        key={src.key}
                        type="button"
                        onClick={() => setKbSourceType(src.key)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                          kbSourceType === src.key
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {src.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="Title (e.g., Pricing & Return Policy)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />

                {kbSourceType === 'qa' ? (
                  <input
                    value={kbQuestion}
                    onChange={(e) => setKbQuestion(e.target.value)}
                    placeholder="Customer Question *"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                ) : null}

                {kbSourceType === 'file' || kbSourceType === 'link' ? (
                  <input
                    value={kbUrl}
                    onChange={(e) => setKbUrl(e.target.value)}
                    placeholder={kbSourceType === 'file' ? 'https://.../brochure.pdf *' : 'https://yoursite.com/faq *'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                ) : null}

                <textarea
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                  rows={3}
                  placeholder={kbSourceType === 'qa' ? 'Answer *' : 'Details / summary for the AI'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />

                <button
                  type="submit"
                  disabled={addingKb}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {addingKb ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Add Source
                </button>
              </form>

              <div className="space-y-2">
                {knowledge.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No training sources added yet.
                  </p>
                ) : (
                  knowledge.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold uppercase text-[10px]">
                            {item.sourceType}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">{item.title}</span>
                        </div>
                        {item.question ? <p className="font-semibold text-slate-700">Q: {item.question}</p> : null}
                        {item.url ? <p className="text-blue-600 break-all">{item.url}</p> : null}
                        {item.content ? <p className="text-slate-600 dark:text-slate-400">{item.content}</p> : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteKnowledge(item.id)}
                        className="text-red-500 hover:text-red-600 p-1"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
