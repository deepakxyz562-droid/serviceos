import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));

import {
  getMetaReplyFlowConfig,
  matchCommentTrigger,
  renderReplyFlowTemplate,
  saveMetaReplyFlowConfig,
} from './reply-flow-config';

describe('meta reply-flow-config', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads defaults and saves comment + DM reply flows while syncing legacy flags', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.tenant.update.mockResolvedValue({});

    const defaults = await getMetaReplyFlowConfig('t1');
    expect(defaults.comment.mode).toBe('ai_and_dm');
    expect(defaults.dm.mode).toBe('ai_24x7');

    const saved = await saveMetaReplyFlowConfig('t1', {
      comment: {
        mode: 'comment_to_dm',
        triggerType: 'keywords',
        keywords: ['price', 'link'],
        dmLink: 'https://bgos.site/offer',
      },
      dm: { mode: 'welcome_flow' },
    });

    expect(saved.comment.mode).toBe('comment_to_dm');
    expect(saved.comment.keywords).toEqual(['price', 'link']);
    expect(saved.comment.dmLink).toBe('https://bgos.site/offer');
    expect(saved.dm.mode).toBe('welcome_flow');

    const persisted = JSON.parse(mockDb.tenant.update.mock.calls[0][0].data.settingsJson);
    expect(persisted.metaCommentAutoReply).toBe(true);
    expect(persisted.omnichannelAutoReply.instagram.commentToDmEnabled).toBe(true);
    expect(persisted.omnichannelAutoReply.instagram.commentKeywords).toEqual(['price', 'link']);
  });

  it('matches comment triggers and renders template placeholders', () => {
    expect(
      matchCommentTrigger('What is the price?', {
        mode: 'comment_to_dm',
        triggerType: 'keywords',
        keywords: ['price', 'link'],
        publicReplyTemplate: '',
        dmTemplate: '',
        dmLink: '',
      }),
    ).toBe(true);

    expect(
      matchCommentTrigger('Nice photo!', {
        mode: 'comment_to_dm',
        triggerType: 'keywords',
        keywords: ['price', 'link'],
        publicReplyTemplate: '',
        dmTemplate: '',
        dmLink: '',
      }),
    ).toBe(false);

    expect(
      matchCommentTrigger('Nice photo!', {
        mode: 'ai_and_dm',
        triggerType: 'all',
        keywords: ['price'],
        publicReplyTemplate: '',
        dmTemplate: '',
        dmLink: '',
      }),
    ).toBe(true);

    expect(
      renderReplyFlowTemplate('Hi {{name}}! Check {{business}}: {{link}}', {
        name: 'Rahul',
        business: 'Siftly',
        link: 'https://bgos.site/offer',
      }),
    ).toBe('Hi Rahul! Check Siftly: https://bgos.site/offer');
  });
});
