'use client';

import type { ReactNode } from 'react';
import { trackFunnelEvent, type FunnelEventName } from '@/lib/analytics/consent';

interface TrackedOutboundLinkProps {
  href: string;
  eventName: FunnelEventName;
  eventParams?: Record<string, unknown>;
  external?: boolean;
  className?: string;
  children: ReactNode;
}

export function TrackedOutboundLink({
  href,
  eventName,
  eventParams,
  external = false,
  className,
  children,
}: TrackedOutboundLinkProps) {
  return (
    <a
      href={href}
      className={className}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      onClick={() => trackFunnelEvent(eventName, eventParams)}
    >
      {children}
    </a>
  );
}
