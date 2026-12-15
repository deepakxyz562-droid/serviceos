'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AGENT_DEFAULT_LANGUAGES,
  AGENT_RESPONSE_LENGTHS,
  AGENT_ROLE_CHIPS,
  AGENT_WORKFLOW_TEMPLATES,
  type FormAgentData,
} from '@/features/forms/types/agent-types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Plus, Sparkles, Trash2, Zap, Send, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Shared Jotform-parity AI Persona controls for Web AI Studio:
 * Role quick chips, Default Language dropdown, Chat/Voice/Email tabs,
 * 4-step Response Length slider (Minimal -> Chatty), and Channel Guidelines.
 */
export function AgentPersonaControls({
  agent,
  onChange,
}: {
  agent: FormAgentData;
  onChange: (updater: (prev: FormAgentData) => FormAgentData) => void;
}) {
  const persona = agent.settings?.persona || {};
  const activeChannel = persona.conversationStyleTab || 'chat';
  const responseLength = persona.responseLength || 'short';
  const defaultLanguage = persona.defaultLanguage || agent.settings?.language || 'English';

  const guidelinesKey =
    activeChannel === 'voice'
      ? 'voiceGuidelines'
      : activeChannel === 'email'
        ? 'emailGuidelines'
        : 'chatGuidelines';
  const guidelines: string[] = Array.isArray(persona[guidelinesKey])
    ? (persona[guidelinesKey] as string[])
    : [];

  const [newRule, setNewRule] = useState('');

  const patchPersona = (
    patch: Partial<NonNullable<NonNullable<FormAgentData['settings']>['persona']>>,
  ) => {
    onChange((prev) => {
      const baseSettings = (prev.settings || {}) as NonNullable<FormAgentData['settings']>;
      return {
        ...prev,
        settings: {
          ...baseSettings,
          ...(patch.defaultLanguage ? { language: patch.defaultLanguage } : {}),
          persona: {
            ...(prev.settings?.persona || {}),
            ...patch,
          },
        },
      };
    });
  };

  const addGuideline = () => {
    const clean = newRule.trim();
    if (!clean) return;
    patchPersona({ [guidelinesKey]: [...guidelines, clean] });
    setNewRule('');
  };

  const removeGuideline = (index: number) => {
    patchPersona({ [guidelinesKey]: guidelines.filter((_, idx) => idx !== index) });
  };

  const lengthIdx = Math.max(
    0,
    AGENT_RESPONSE_LENGTHS.findIndex((item) => item.key === responseLength),
  );

  return (
    <div className="space-y-5 pt-3 border-t border-slate-100 dark:border-slate-800">
      {/* Role Quick Chips + Default Language */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Quick Agent Role Presets
          </span>
          <div className="flex flex-wrap gap-1.5">
            {AGENT_ROLE_CHIPS.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, roleTitle: role }))}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all',
                  (agent.roleTitle || '').trim() === role
                    ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-700 dark:text-teal-300'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900',
                )}
              >
                {role}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            Default Language
          </label>
          <select
            value={defaultLanguage}
            onChange={(e) => patchPersona({ defaultLanguage: e.target.value })}
            className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            {AGENT_DEFAULT_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Conversation Style Tabs + 4-Step Slider + Guidelines */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 bg-slate-50/60 dark:bg-slate-900/40">
        <div>
          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Conversation Style
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Configure response length and channel guidelines across Chat, Voice, and Email.
          </p>
        </div>

        <div className="flex items-center gap-4 border-b border-slate-200 dark:border-slate-800">
          {(['chat', 'voice', 'email'] as const).map((channel) => {
            const active = activeChannel === channel;
            return (
              <button
                key={channel}
                type="button"
                onClick={() => patchPersona({ conversationStyleTab: channel })}
                className={cn(
                  'pb-2 text-xs font-semibold capitalize border-b-2 transition-colors',
                  active
                    ? 'border-teal-600 text-teal-700 dark:text-teal-300'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200',
                )}
              >
                {channel}
              </button>
            );
          })}
        </div>

        {/* 4-Step Slider */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">
              {activeChannel} Response Length
            </span>
            <Badge variant="outline" className="text-[10px] font-bold text-teal-700 border-teal-300 bg-teal-50">
              {AGENT_RESPONSE_LENGTHS[lengthIdx]?.label || 'Short'}
            </Badge>
          </div>
          <input
            type="range"
            min={0}
            max={AGENT_RESPONSE_LENGTHS.length - 1}
            step={1}
            value={lengthIdx}
            onChange={(e) => {
              const idx = Number(e.target.value);
              const step = AGENT_RESPONSE_LENGTHS[idx];
              if (step) patchPersona({ responseLength: step.key });
            }}
            className="w-full accent-teal-600 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            {AGENT_RESPONSE_LENGTHS.map((step) => (
              <button
                key={step.key}
                type="button"
                onClick={() => patchPersona({ responseLength: step.key })}
                className={cn(
                  'cursor-pointer',
                  step.key === responseLength ? 'font-bold text-teal-700 dark:text-teal-300' : '',
                )}
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>

        {/* Editable Guidelines */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block capitalize">
            {activeChannel} Guidelines
          </span>
          {guidelines.map((rule, idx) => (
            <div
              key={`${idx}-${rule.slice(0, 10)}`}
              className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs"
            >
              <span className="flex-1 text-slate-800 dark:text-slate-200">{rule}</span>
              <button
                type="button"
                onClick={() => removeGuideline(idx)}
                className="text-slate-400 hover:text-red-600 p-1"
                title="Delete guideline"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}

          <div className="flex gap-2">
            <input
              type="text"
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addGuideline();
                }
              }}
              placeholder="Add a behavioral guideline rule…"
              className="flex-1 h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addGuideline}
              disabled={!newRule.trim()}
              className="h-8 text-xs font-semibold rounded-xl gap-1"
            >
              <Plus className="size-3.5" />
              Add new
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Web Studio card for Teach Your Agent + Workflows (reuses /api/ai/knowledge, /api/workflows, /api/ai/generate-workflow).
 */
export function AgentTeachAndWorkflowPanel({
  agent,
  onChange,
}: {
  agent: FormAgentData;
  onChange: (updated: FormAgentData) => void;
}) {
  const [teachInput, setTeachInput] = useState('');
  const [teaching, setTeaching] = useState(false);
  const [wfPrompt, setWfPrompt] = useState('');
  const [generatingWf, setGeneratingWf] = useState(false);
  const [workflows, setWorkflows] = useState<Array<{ id: string; name: string; active: boolean }>>([]);

  const loadWorkflows = useCallback(async () => {
    try {
      const res = await fetch('/api/workflows?limit=20');
      if (res.ok) {
        const data = await res.json();
        setWorkflows(data.workflows || []);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  const handleTeach = async () => {
    const clean = teachInput.trim();
    if (!clean || teaching) return;
    setTeaching(true);
    try {
      const res = await fetch('/api/ai/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Owner Teaching (${new Date().toLocaleDateString()})`,
          text: clean,
          sourceType: 'manual',
        }),
      });
      if (!res.ok) throw new Error('Failed to index instruction');

      const persona = agent.settings?.persona || {};
      const existing = Array.isArray(persona.chatGuidelines) ? persona.chatGuidelines : [];
      onChange({
        ...agent,
        settings: {
          ...(agent.settings || ({} as NonNullable<FormAgentData['settings']>)),
          persona: {
            ...persona,
            chatGuidelines: existing.includes(clean) ? existing : [...existing, clean],
          },
        },
      });
      setTeachInput('');
      toast.success('Trained! Saved to knowledge base & chat guidelines.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not train right now');
    } finally {
      setTeaching(false);
    }
  };

  const handleGenerateWorkflow = async (overridePrompt?: string, fallbackName?: string) => {
    const text = (overridePrompt ?? wfPrompt).trim();
    if (!text || generatingWf) return;
    setGeneratingWf(true);
    try {
      let wfJson: Record<string, any> = { name: fallbackName || text.slice(0, 48), nodes: [], edges: [] };
      const genRes = await fetch('/api/ai/generate-workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      }).catch(() => null);
      if (genRes?.ok) {
        const parsed = await genRes.json().catch(() => null);
        if (parsed?.name) wfJson = parsed;
      }

      const saveRes = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: wfJson.name || fallbackName || 'Agent Workflow',
          description: text,
          definitionJson: JSON.stringify(wfJson),
          active: true,
        }),
      });
      if (!saveRes.ok) throw new Error('Failed to create workflow');
      setWfPrompt('');
      await loadWorkflows();
      toast.success(`Workflow "${wfJson.name}" activated!`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create workflow');
    } finally {
      setGeneratingWf(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
      {/* Teach Your Agent */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            Teach Your Agent by Talking
          </h4>
          <p className="text-[11px] text-slate-500">
            Type any rule, holiday closure, or policy in plain words to index it and add to Chat Guidelines.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={teachInput}
            onChange={(e) => setTeachInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleTeach();
              }
            }}
            placeholder="e.g. We are closed Sundays & offer free site visits."
            className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => void handleTeach()}
            disabled={!teachInput.trim() || teaching}
            className="h-9 bg-teal-600 hover:bg-teal-700 text-white rounded-xl gap-1.5 text-xs"
          >
            {teaching ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Teach
          </Button>
        </div>
      </div>

      {/* Workflows */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Agent Workflows
            </h4>
            <p className="text-[11px] text-slate-500">
              Create multi-step escalations, alerts & follow-ups
            </p>
          </div>
          <Badge variant="outline" className="text-[10px]">
            {workflows.length} active
          </Badge>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={wfPrompt}
            onChange={(e) => setWfPrompt(e.target.value)}
            placeholder="Describe automation rule…"
            className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => void handleGenerateWorkflow()}
            disabled={!wfPrompt.trim() || generatingWf}
            className="h-9 bg-slate-900 text-white rounded-xl gap-1.5 text-xs"
          >
            {generatingWf ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            Generate
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {AGENT_WORKFLOW_TEMPLATES.slice(0, 3).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              disabled={generatingWf}
              onClick={() => void handleGenerateWorkflow(tpl.prompt, tpl.title)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              <Zap className="size-3 text-teal-600" />
              {tpl.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
