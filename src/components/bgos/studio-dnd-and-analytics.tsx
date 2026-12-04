'use client';

import React, { useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  Copy,
  GripVertical,
  Instagram,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { BgosCustomLink, BgosPageAnalyticsSummary } from '../../../shared/bgos-contracts';

function SortableLinkRow({
  lnk,
  idx,
  total,
  onToggle,
  onMove,
  onDelete,
}: {
  lnk: BgosCustomLink;
  idx: number;
  total: number;
  onToggle: (id: string, val: boolean) => void;
  onMove: (idx: number, delta: -1 | 1) => void;
  onDelete: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: lnk.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/25 p-3 ${
        isDragging ? 'ring-2 ring-emerald-500/40 bg-background shadow-md' : ''
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder ${lnk.title}`}
        className="cursor-grab touch-none rounded-lg p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-foreground">{lnk.title}</span>
          {lnk.featured && <Badge className="bg-emerald-600 text-[10px]">Featured</Badge>}
          {lnk.badge && <Badge variant="secondary" className="text-[10px]">{lnk.badge}</Badge>}
        </div>
        <p className="truncate text-xs text-muted-foreground">{lnk.url}</p>
      </div>

      <div className="flex items-center gap-1">
        <Switch
          checked={lnk.enabled !== false}
          onCheckedChange={(val) => onToggle(lnk.id, val)}
        />
        <Button size="icon" variant="ghost" disabled={idx === 0} onClick={() => onMove(idx, -1)}>
          <ArrowUp className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon" variant="ghost" disabled={idx === total - 1} onClick={() => onMove(idx, 1)}>
          <ArrowDown className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon" variant="ghost" onClick={() => onDelete(lnk.id)}>
          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
        </Button>
      </div>
    </div>
  );
}

/** Drag-and-drop + accessible arrow link list for Business Page Studio. */
export function SortableLinksList({
  links,
  onReorder,
  onMove,
  onToggle,
  onDelete,
}: {
  links: BgosCustomLink[];
  onReorder: (next: BgosCustomLink[]) => void;
  onMove: (idx: number, delta: -1 | 1) => void;
  onToggle: (id: string, val: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = links.findIndex((i) => i.id === active.id);
    const newIndex = links.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(links, oldIndex, newIndex).map((item, idx) => ({
      ...item,
      order: idx,
    }));
    onReorder(reordered);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={links.map((l) => l.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-2.5">
          {links.map((lnk, idx) => (
            <SortableLinkRow
              key={lnk.id}
              lnk={lnk}
              idx={idx}
              total={links.length}
              onMove={onMove}
              onToggle={onToggle}
              onDelete={onDelete}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

/** Views & Clicks trend chart + CTR-annotated top links breakdown. */
export function PageAnalyticsChartAndLinks({
  analytics,
}: {
  analytics: BgosPageAnalyticsSummary;
}) {
  const series = (analytics.dailySeries || []).slice(-14);
  const maxVal = Math.max(
    1,
    ...series.map((d) => Math.max(d.views || 0, d.clicks || 0)),
  );

  return (
    <div className="space-y-4">
      {series.length > 0 && (
        <div className="rounded-xl border border-border p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
              Daily Views vs. Clicks (Last {series.length} Days)
            </p>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-300" />
                Views
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" />
                Clicks
              </span>
            </div>
          </div>

          <div className="flex h-28 items-end gap-1.5">
            {series.map((d) => {
              const viewPct = Math.max(4, Math.round(((d.views || 0) / maxVal) * 100));
              const clickPct = Math.max(d.clicks > 0 ? 6 : 2, Math.round(((d.clicks || 0) / maxVal) * 100));
              const shortDate = d.date.slice(5);
              return (
                <div key={d.date} className="group flex flex-1 flex-col items-center gap-1">
                  <div className="flex h-22 w-full items-end justify-center gap-0.5">
                    <div
                      title={`${d.date}: ${d.views} views`}
                      className="w-1/2 rounded-t bg-slate-200 transition-all group-hover:bg-slate-300"
                      style={{ height: `${viewPct}%` }}
                    />
                    <div
                      title={`${d.date}: ${d.clicks} clicks`}
                      className="w-1/2 rounded-t bg-emerald-500 transition-all group-hover:bg-emerald-600"
                      style={{ height: `${clickPct}%` }}
                    />
                  </div>
                  <span className="text-[9px] font-medium text-muted-foreground">{shortDate}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-border p-3.5">
          <p className="text-xs font-bold text-foreground">Top Clicked Links (CTR)</p>
          {analytics.topLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">No custom link clicks recorded yet.</p>
          ) : (
            analytics.topLinks.map((item) => {
              const ctr =
                analytics.views > 0
                  ? Math.min(100, Math.round((item.clicks / analytics.views) * 1000) / 10)
                  : 0;
              return (
                <div key={item.linkId} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-foreground">{item.title}</span>
                  <span className="shrink-0 font-bold text-emerald-600">
                    {item.clicks} {analytics.views > 0 ? `(${ctr}%)` : ''}
                  </span>
                </div>
              );
            })
          )}
        </div>

        <div className="space-y-2 rounded-xl border border-border p-3.5">
          <p className="text-xs font-bold text-foreground">Traffic Sources</p>
          {analytics.sources.length === 0 ? (
            <p className="text-xs text-muted-foreground">No visits tracked yet.</p>
          ) : (
            analytics.sources.map((s) => (
              <div key={s.source} className="flex items-center justify-between text-xs capitalize">
                <span className="font-medium text-foreground">{s.source}</span>
                <span className="font-bold text-foreground">{s.count}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const BIO_GUIDES = [
  {
    id: 'instagram',
    label: 'Instagram',
    steps: [
      'Open your Instagram profile and tap Edit profile -> Links -> Add external link.',
      'Paste your BGOS page URL (add ?src=ig to track Instagram clicks separately).',
      'Pin or mention your link in Reels & Stories using the Link sticker.',
    ],
    param: '?src=ig',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp Business',
    steps: [
      'Open WhatsApp Business -> Business tools -> Business profile -> Website.',
      'Paste your BGOS URL (?src=wa) and set it as your greeting / away-message link.',
    ],
    param: '?src=wa',
  },
  {
    id: 'google',
    label: 'Google Profile',
    steps: [
      'Open your Google Business Profile -> Edit profile -> Contact -> Website.',
      'Paste your BGOS URL (?src=gbp) so Maps searchers see links, reviews & booking together.',
    ],
    param: '?src=gbp',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    steps: [
      'Open YouTube Studio -> Customization -> Basic info -> Links.',
      'Add your BGOS link above the fold so viewers can book, buy, or pay via UPI in 1 tap.',
    ],
    param: '?src=youtube',
  },
] as const;

/** Step-by-step copy helper to add the BGOS URL to social bios with attribution tracking. */
export function BioSetupGuideCard({ liveUrl }: { liveUrl: string }) {
  const [platform, setPlatform] = useState<(typeof BIO_GUIDES)[number]['id']>('instagram');
  const [copied, setCopied] = useState(false);
  const current = BIO_GUIDES.find((g) => g.id === platform) || BIO_GUIDES[0];
  const trackedUrl = `${liveUrl}${current.param}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trackedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Instagram className="h-4 w-4 text-pink-600" />
            Add Your Link to Social Bios
          </h3>
          <p className="text-xs text-muted-foreground">
            Copy a platform-tagged link so Analytics automatically tracks traffic from each bio.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {BIO_GUIDES.map((g) => (
          <Button
            key={g.id}
            size="sm"
            variant={platform === g.id ? 'default' : 'outline'}
            onClick={() => setPlatform(g.id)}
          >
            {g.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
        <span className="truncate font-mono font-semibold text-foreground">{trackedUrl}</span>
        <Button size="sm" variant="outline" onClick={handleCopy} className="h-7 gap-1 px-2.5 text-xs">
          {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy Tracked Link'}
        </Button>
      </div>

      <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
        {current.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
