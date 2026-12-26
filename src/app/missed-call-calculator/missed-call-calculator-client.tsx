'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { PhoneMissed, DollarSign, ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function MissedCallCalculatorClient() {
  const [missedPerWeek, setMissedPerWeek] = useState(5);
  const [avgJobValue, setAvgJobValue] = useState(450);
  const [closeRatePct, setCloseRatePct] = useState(40);
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const metrics = useMemo(() => {
    const monthlyCalls = missedPerWeek * 4.33;
    const lostJobsMonth = Math.round(monthlyCalls * (closeRatePct / 100));
    const monthlyLoss = Math.round(monthlyCalls * (closeRatePct / 100) * avgJobValue);
    const annualLoss = monthlyLoss * 12;
    return { lostJobsMonth, monthlyLoss, annualLoss };
  }, [missedPerWeek, avgJobValue, closeRatePct]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    setSubmitted(true);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-5 items-start">
      <Card className="lg:col-span-3 border-border/80 shadow-sm">
        <CardContent className="p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex justify-between text-sm font-semibold mb-2">
              <Label htmlFor="missed-calls">Missed calls per week (on tools / driving)</Label>
              <span className="text-emerald-600 font-bold">{missedPerWeek} calls/wk</span>
            </div>
            <input
              id="missed-calls"
              type="range"
              min={1}
              max={30}
              value={missedPerWeek}
              onChange={(e) => setMissedPerWeek(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-sm font-semibold mb-2">
              <Label htmlFor="avg-job">Average job value</Label>
              <span className="text-emerald-600 font-bold">${avgJobValue.toLocaleString()}</span>
            </div>
            <input
              id="avg-job"
              type="range"
              min={100}
              max={3000}
              step={50}
              value={avgJobValue}
              onChange={(e) => setAvgJobValue(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-sm font-semibold mb-2">
              <Label htmlFor="close-rate">Calls that normally turn into booked jobs</Label>
              <span className="text-emerald-600 font-bold">{closeRatePct}%</span>
            </div>
            <input
              id="close-rate"
              type="range"
              min={10}
              max={80}
              step={5}
              value={closeRatePct}
              onChange={(e) => setCloseRatePct(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>

          <div className="rounded-xl bg-muted/50 border border-border p-4 text-xs text-muted-foreground">
            <strong className="text-foreground">Industry benchmark:</strong> 85% of homeowners who hit voicemail call the next tradie on Google instead of leaving a message.
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2 border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-50/80 to-white dark:from-emerald-950/30 dark:to-slate-900 shadow-md">
        <CardContent className="p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 dark:bg-rose-950/60 px-3 py-1 text-xs font-bold text-rose-700 dark:text-rose-300">
            <PhoneMissed className="size-3.5" />
            Estimated Missed Revenue
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              Lost Per Month
            </p>
            <p className="text-4xl font-extrabold text-foreground mt-1 flex items-center gap-1">
              <DollarSign className="size-7 text-rose-600" />
              {metrics.monthlyLoss.toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              ~{metrics.lostJobsMonth} booked jobs/mo ·{' '}
              <strong className="text-foreground">
                ${metrics.annualLoss.toLocaleString()}/year
              </strong>
            </p>
          </div>

          {!submitted ? (
            <form onSubmit={handleSubmit} className="space-y-3 pt-2 border-t border-border">
              <Label htmlFor="calc-email" className="text-xs font-semibold">
                Get your ROI breakdown + test Ava (our 24/7 AI Receptionist) free:
              </Label>
              <Input
                id="calc-email"
                type="email"
                required
                placeholder="you@yourtradebusiness.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700">
                <Sparkles className="size-4 mr-2" />
                Unlock Free AI Receptionist Demo
              </Button>
            </form>
          ) : (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-4" />
                Ready to recover ${metrics.monthlyLoss.toLocaleString()}/mo!
              </div>
              <Link
                href={`/?auth=register&utm_source=missed_call_calculator&email=${encodeURIComponent(email.trim())}`}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                Start Free &amp; Test AI Receptionist
                <ArrowRight className="size-4" />
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
