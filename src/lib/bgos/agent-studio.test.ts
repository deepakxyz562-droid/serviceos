import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));

import {
  addBgosKnowledgeItem,
  buildBgosAgentSystemPromptAddendum,
  deleteBgosKnowledgeItem,
  getBgosAgentStudioConfig,
  saveBgosAgentStudioPatch,
  toggleBgosKnowledgeItem,
} from './agent-studio';

describe('bgos agent-studio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads default persona and saves persona + testMode', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.tenant.update.mockResolvedValue({});

    const initial = await getBgosAgentStudioConfig('t1');
    expect(initial.persona.name).toBe('BGOS Assistant');
    expect(initial.knowledge).toEqual([]);

    const updated = await saveBgosAgentStudioPatch('t1', {
      persona: {
        name: 'Willa',
        role: 'Customer Support Agent',
        tone: 'professional',
        responseLength: 'minimal',
        guidelines: ['Always confirm booking slot.'],
      },
      testMode: true,
    });

    expect(updated.persona.name).toBe('Willa');
    expect(updated.persona.tone).toBe('professional');
    expect(updated.persona.responseLength).toBe('minimal');
    expect(updated.testMode).toBe(true);
    expect(mockDb.tenant.update).toHaveBeenCalledTimes(1);
  });

  it('adds, toggles, deletes knowledge sources and builds prompt addendum', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.tenant.update.mockResolvedValue({});

    const qaItem = await addBgosKnowledgeItem('t1', {
      sourceType: 'qa',
      title: 'Timings FAQ',
      question: 'What are your hours?',
      content: 'Open 9 AM to 8 PM daily.',
    });
    expect(qaItem.sourceType).toBe('qa');
    expect(qaItem.enabled).toBe(true);

    mockDb.tenant.findUnique.mockResolvedValue({
      settingsJson: JSON.stringify({
        agentStudio: {
          persona: { name: 'Willa', role: 'Support', tone: 'friendly', responseLength: 'short', guidelines: ['Be polite.'] },
          knowledge: [qaItem],
        },
      }),
    });

    const prompt = await buildBgosAgentSystemPromptAddendum('t1');
    expect(prompt).toContain('Willa');
    expect(prompt).toContain('What are your hours?');
    expect(prompt).toContain('Open 9 AM to 8 PM daily.');

    const toggled = await toggleBgosKnowledgeItem('t1', qaItem.id, false);
    expect(toggled.enabled).toBe(false);

    const deleted = await deleteBgosKnowledgeItem('t1', qaItem.id);
    expect(deleted).toBe(true);
  });
});
