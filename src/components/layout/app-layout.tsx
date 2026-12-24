'use client';
import { useBgosDocumentBrand } from '@/components/bgos/document-brand';

import type { ViewType } from '@/types/workflow';
import { bgosView } from '../../../shared/bgos-navigation';
import { isGptFormWorkspace, isChatbotlyWorkspace, isBosWorkspace, getAppProduct } from '../../../shared/product-context';

import { lazy, Suspense, Component, ReactNode, ErrorInfo, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '@/store/app-store';
import { useIsMobile } from '@/hooks/use-mobile';
import { BgosNavigation, BgosMobileNavigation } from '@/components/bgos/navigation';
import '@/components/bgos/workspace.css';
import { AppSidebar } from '@/components/layout/sidebar';
import { AppHeader } from '@/components/layout/header';
import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { TrialBanner } from '@/components/layout/trial-banner';
import { UpgradeModal } from '@/components/layout/upgrade-modal';
import { qk } from '@/lib/query-keys';
// A7: Reusable ViewCache component extracted from this file. The view-history
// logic + display:none toggling now lives in view-cache.tsx and can be shared
// with the employee + customer portal layouts.
import { ViewCache } from '@/components/layout/view-cache';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useTrialStatus, TrialPaywallOverlay, PastDueBanner } from '@/components/billing/trial-paywall';
import { TenantPushManager } from '@/components/pwa/tenant-push-manager';
import { CreateFormOrAgentModal } from '@/features/forms/components/wizard/create-form-or-agent-modal';
import { EmergencySosModal, SosDistressAlert } from '@/components/safety/emergency-sos-modal';
import { useRealtime } from '@/hooks/use-realtime';

// ─── Lazy-loaded views — organized by module ──────────────────────────────────

// BGOS Workstations
const BgosSettings = lazy(() => import('@/components/bgos/settings').then(m => ({ default: m.BgosSettings })));
const BgosBilling = lazy(() => import('@/components/bgos/billing').then(m => ({ default: m.BgosBilling })));
const BgosDashboard = lazy(() => import('@/components/bgos/dashboard').then(m => ({ default: m.BgosDashboard })));
const BgosReviewsWorkstation = lazy(() => import('@/components/bgos/reviews-workstation').then(m => ({ default: m.BgosReviewsWorkstation })));
const BgosGbpAiHub = lazy(() => import('@/components/bgos/gbp-ai-hub').then(m => ({ default: m.GbpAiHub })));
const BgosOmnichannelInbox = lazy(() => import('@/components/bgos/omnichannel-inbox').then(m => ({ default: m.BgosOmnichannelInbox })));
const BgosHelpdeskWorkstation = lazy(() => import('@/components/bgos/helpdesk-workstation').then(m => ({ default: m.BgosHelpdeskWorkstation })));
const BgosSocialMarketing = lazy(() => import('@/components/bgos/social-marketing').then(m => ({ default: m.BgosSocialMarketing })));
const BgosLeadsWorkstation = lazy(() => import('@/components/bgos/leads-workstation').then(m => ({ default: m.BgosLeadsWorkstation })));
const BgosBusinessPageStudio = lazy(() => import('@/components/bgos/business-page-studio').then(m => ({ default: m.BgosBusinessPageStudio })));
const BgosWhatsappCampaignsWorkstation = lazy(() => import('@/components/bgos/whatsapp-campaigns-workstation').then(m => ({ default: m.BgosWhatsappCampaignsWorkstation })));
const BgosOrderDesk = lazy(() => import('@/components/bgos/bgos-order-desk').then(m => ({ default: m.BgosOrderDesk })));
const DashboardView = lazy(() => import('@/components/views/dashboard-view').then(m => ({ default: m.DashboardView })));

// CRM
const LeadsView = lazy(() => import('@/components/views/leads-view').then(m => ({ default: m.LeadsView })));
const ContactsView = lazy(() => import('@/components/views/contacts-view').then(m => ({ default: m.ContactsView })));
const CustomersView = lazy(() => import('@/components/views/crm-view').then(m => ({ default: m.CrmView })));
const Customer360View = lazy(() => import('@/components/views/customer-360-view').then(m => ({ default: m.Customer360View })));
const SalesPipelineView = lazy(() => import('@/components/views/sales-pipeline-view').then(m => ({ default: m.SalesPipelineView })));

// Communication
const BroadcastView = lazy(() => import('@/components/views/broadcast-view').then(m => ({ default: m.BroadcastView })));
const CampaignsView = lazy(() => import('@/components/views/campaigns-view').then(m => ({ default: m.CampaignsView })));
const MarketingTemplatesView = lazy(() => import('@/components/views/marketing-templates-view').then(m => ({ default: m.MarketingTemplatesView })));
const OmnichannelView = lazy(() => import('@/components/views/omnichannel-view').then(m => ({ default: m.OmnichannelView })));
const WhatsAppView = lazy(() => import('@/components/views/whatsapp-view').then(m => ({ default: m.WhatsAppView })));
const LiveChatView = lazy(() => import('@/components/views/live-chat-view').then(m => ({ default: m.LiveChatView })));
const SmsNumbersView = lazy(() => import('@/components/views/sms-numbers-view').then(m => ({ default: m.SmsNumbersView })));

// Automation
const WorkflowsView = lazy(() => import('@/components/views/workflows-view').then(m => ({ default: m.WorkflowsView })));
const CanvasView = lazy(() => import('@/components/views/canvas-view').then(m => ({ default: m.CanvasView })));
const TriggersView = lazy(() => import('@/components/views/triggers-view').then(m => ({ default: m.TriggersView })));
const VariablesView = lazy(() => import('@/components/views/variables-view').then(m => ({ default: m.VariablesView })));
const ExecutionsView = lazy(() => import('@/components/views/executions-view').then(m => ({ default: m.ExecutionsView })));
const FormBuilderView = lazy(() => import('@/components/views/form-builder-view').then(m => ({ default: m.FormBuilderView })));
const FormSubmissionsView = lazy(() => import('@/components/views/form-submissions-view').then(m => ({ default: m.FormSubmissionsView })));
const CreatorProfileView = lazy(() => import('@/components/views/creator-profile-view').then(m => ({ default: m.CreatorProfileView })));
const CreatorOffersView = lazy(() => import('@/components/views/creator-offers-view').then(m => ({ default: m.CreatorOffersView })));
const WorkflowAutomationsView = lazy(() => import('@/components/views/workflow-automations-view').then(m => ({ default: m.WorkflowAutomationsView })));

// Operations
const BookingView = lazy(() => import('@/components/views/booking-view').then(m => ({ default: m.BookingView })));
const CalendarView = lazy(() => import('@/components/views/calendar-view').then(m => ({ default: m.CalendarView })));
const JobsView = lazy(() => import('@/components/views/jobs-view').then(m => ({ default: m.JobsView })));
const DispatchView = lazy(() => import('@/components/views/dispatch-view').then(m => ({ default: m.DispatchView })));
const EmployeesView = lazy(() => import('@/components/views/employees-view').then(m => ({ default: m.EmployeesView })));
const EmployeePerformanceView = lazy(() => import('@/components/views/employee-performance-view').then(m => ({ default: m.EmployeePerformanceView })));
const TimesheetView = lazy(() => import('@/components/views/timesheet-view').then(m => ({ default: m.TimesheetView })));

// Operations — Inventory
const InventoryView = lazy(() => import('@/components/views/inventory-view').then(m => ({ default: m.InventoryView })));
const PurchaseOrdersView = lazy(() => import('@/components/views/purchase-orders-view').then(m => ({ default: m.PurchaseOrdersView })));

// Finance
const QuotesView = lazy(() => import('@/components/views/quotes-view').then(m => ({ default: m.QuotesView })));
const QuoteFlowView = lazy(() => import('@/components/views/quote-flow-view').then(m => ({ default: m.QuoteFlowView })));
const InvoicesView = lazy(() => import('@/components/views/invoices-view').then(m => ({ default: m.InvoicesView })));
const BillingView = lazy(() => import('@/components/views/billing-view').then(m => ({ default: m.BillingView })));
const ExpensesView = lazy(() => import('@/components/views/expenses-view').then(m => ({ default: m.ExpensesView })));

// System
const CredentialsView = lazy(() => import('@/components/views/credentials-view').then(m => ({ default: m.CredentialsView })));
const IntegrationsView = lazy(() => import('@/components/views/integrations-view').then(m => ({ default: m.IntegrationsView })));
const SettingsView = lazy(() => import('@/components/views/settings-view').then(m => ({ default: m.SettingsView })));
const GptFormSettingsView = lazy(() => import('@/components/views/gptform-settings-view').then(m => ({ default: m.GptFormSettingsView })));
const BrandBrainView = lazy(() => import('@/components/views/tenant/brand-brain-view').then(m => ({ default: m.BrandBrainView })));
const ReportsView = lazy(() => import('@/components/views/reports-view').then(m => ({ default: m.ReportsView })));
const ActivityLogsView = lazy(() => import('@/components/views/activity-logs-view').then(m => ({ default: m.ActivityLogsView })));
const HistoryView = lazy(() => import('@/components/views/history-view').then(m => ({ default: m.HistoryView })));
const NotificationsView = lazy(() => import('@/components/views/notifications-view').then(m => ({ default: m.NotificationsView })));

// Portals
const CustomerPortalView = lazy(() => import('@/components/views/customer-portal-view').then(m => ({ default: m.CustomerPortalView })));
const EmployeePortalView = lazy(() => import('@/components/views/employee-portal-view').then(m => ({ default: m.EmployeePortalView })));

// AI & Extras
const AiAssistantView = lazy(() => import('@/components/views/ai-assistant-view').then(m => ({ default: m.AiAssistantView })));
const ChatbotBuilderView = lazy(() => import('@/components/views/chatbot-builder-view').then(m => ({ default: m.ChatbotBuilderView })));

// AI Receptionist (Vapi.ai BYOK)
const CallTrackerView = lazy(() => import('@/components/views/call-tracker-view').then(m => ({ default: m.CallTrackerView })));
const AiReceptionistView = lazy(() => import('@/components/ai-receptionist/ai-receptionist-settings').then(m => ({ default: m.AiReceptionistSettings })));
const AiAgentsView = lazy(() => import('@/components/views/ai-agents-view').then(m => ({ default: m.AiAgentsView })));
// (aiPhoneNumbers view removed — phone numbers now managed in Settings → Communication → Dedicated Phone Number.
//  The view type is kept in the type union for backward-compat; deep links to 'aiPhoneNumbers' will render SmsNumbersView.)
const AiCallHistoryView = lazy(() => import('@/components/views/ai-call-history-view').then(m => ({ default: m.AiCallHistoryView })));
const RetargetingView = lazy(() => import('@/components/views/retargeting-view').then(m => ({ default: m.RetargetingView })));
const SegmentsView = lazy(() => import('@/components/views/segments-view').then(m => ({ default: m.SegmentsView })));
const MarketingAnalyticsView = lazy(() => import('@/components/views/marketing-analytics-view').then(m => ({ default: m.MarketingAnalyticsView })));
const ServiceCatalogView = lazy(() => import('@/components/views/service-catalog-view').then(m => ({ default: m.ServiceCatalogView })));
const RecurringJobsView = lazy(() => import('@/components/views/recurring-jobs-view').then(m => ({ default: m.RecurringJobsView })));
const CommunicationProvidersView = lazy(() => import('@/components/views/communication-providers-view').then(m => ({ default: m.CommunicationProvidersView })));
const ReviewsView = lazy(() => import('@/components/views/reviews-view').then(m => ({ default: m.ReviewsView })));
const LeadDiscoveryView = lazy(() => import('@/components/views/lead-discovery-view').then(m => ({ default: m.LeadDiscoveryView })));
const JourneyAutomationView = lazy(() => import('@/components/views/journey-automation-view').then(m => ({ default: m.JourneyAutomationView })));
const MarketplaceView = lazy(() => import('@/components/views/marketplace-view').then(m => ({ default: m.MarketplaceView })));
const ProviderMarketplaceDashboard = lazy(() => import('@/components/marketplace/provider-marketplace-dashboard').then(m => ({ default: m.ProviderMarketplaceDashboard })));
const ClaimBusinessView = lazy(() => import('@/components/views/claim-business-view').then(m => ({ default: m.ClaimBusinessView })));
const ListingProviderDashboard = lazy(() => import('@/components/marketplace/listing-provider-dashboard').then(m => ({ default: m.ListingProviderDashboard })));
const EnterpriseView = lazy(() => import('@/components/views/enterprise-view').then(m => ({ default: m.EnterpriseView })));
const AiCampaignGeneratorView = lazy(() => import('@/components/views/ai-campaign-generator-view').then(m => ({ default: m.AiCampaignGeneratorView })));
const WebviewEngineView = lazy(() => import('@/components/views/webview-engine-view').then(m => ({ default: m.WebviewEngineView })));
const AdsIntegrationView = lazy(() => import('@/components/views/ads-integration-view').then(m => ({ default: m.AdsIntegrationView })));
const KnowledgeBaseView = lazy(() => import('@/components/views/knowledge-base-view').then(m => ({ default: m.KnowledgeBaseView })));
const DocumentCenterView = lazy(() => import('@/components/views/document-center-view').then(m => ({ default: m.DocumentCenterView })));
const VersionHistoryView = lazy(() => import('@/components/views/version-history-view').then(m => ({ default: m.VersionHistoryView })));
const SaaSDashboardView = lazy(() => import('@/components/views/saas-dashboard-view').then(m => ({ default: m.SaaSDashboardView })));
const FormsDashboardView = lazy(() => import('@/components/views/forms-dashboard-view').then(m => ({ default: m.FormsDashboardView })));
const FormsAnalyticsView = lazy(() => import('@/components/views/forms-analytics-view').then(m => ({ default: m.FormsAnalyticsView })));
const OperationsView = lazy(() => import('@/components/views/operations-view').then(m => ({ default: m.OperationsView })));
const CommerceView = lazy(() => import('@/components/views/commerce-view').then(m => ({ default: m.CommerceView })));
const CrmView = lazy(() => import('@/components/views/crm-view').then(m => ({ default: m.CrmView })));
const SchedulingView = lazy(() => import('@/components/views/scheduling-view').then(m => ({ default: m.SchedulingView })));

// Audience (enterprise CRM: Contacts → Groups → Tags → Segments → Campaigns)
const GroupsView = lazy(() => import('@/components/views/groups-view').then(m => ({ default: m.GroupsView })));
const TagsView = lazy(() => import('@/components/views/tags-view').then(m => ({ default: m.TagsView })));
const ContactImportsView = lazy(() => import('@/components/views/contact-imports-view').then(m => ({ default: m.ContactImportsView })));
const ContactExportsView = lazy(() => import('@/components/views/contact-exports-view').then(m => ({ default: m.ContactExportsView })));
const AudienceAnalyticsView = lazy(() => import('@/components/views/audience-analytics-view').then(m => ({ default: m.AudienceAnalyticsView })));
const EmailCampaignsView = lazy(() => import('@/components/views/email-campaigns-view').then(m => ({ default: m.EmailCampaignsView })));
const EmailProvidersView = lazy(() => import('@/components/views/email-providers-view').then(m => ({ default: m.EmailProvidersView })));
const EmailTemplatesView = lazy(() => import('@/components/views/email-templates-view').then(m => ({ default: m.EmailTemplatesView })));
const ChannelsView = lazy(() => import('@/components/views/channels-view').then(m => ({ default: m.default || m.ChannelsView })));

// Template Studio
const TemplateStudioView = lazy(() => import('@/components/templates/template-studio-view').then(m => ({ default: m.TemplateStudioView })));

// Super Admin
const SuperAdminView = lazy(() => import('@/components/views/superadmin-view').then(m => ({ default: m.SuperAdminView })));

// Help & Support Center
const HelpCenterView = lazy(() => import('@/components/views/help-center-view').then(m => ({ default: m.HelpCenterView })));
const HelpAdminView = lazy(() => import('@/components/views/help-admin-view').then(m => ({ default: m.HelpAdminView })));

// Social Media — unified tabbed page (consolidates Accounts / Create Post / Posts / Analytics)
const SocialMediaView = lazy(() => import('@/components/views/tenant/social-media-view').then(m => ({ default: m.SocialMediaView })));

// Marketplace Hub — unified tabbed page (consolidates My Listing + Claim Business)
const MarketplaceHubView = lazy(() => import('@/components/views/marketplace-hub-view').then(m => ({ default: m.MarketplaceHubView })));

// ─── Smart marketplace dashboard wrapper ────────────────────────────────────
// Picks the right dashboard based on the tenant's signupMode:
//   - listing_only / claimed_free → ListingProviderDashboard (2-tab minimal)
//   - everything else             → ProviderMarketplaceDashboard (6-tab CRM)
//
// Exported so the MarketplaceHubView can use it for the "My Listing" tab.
export function MarketplaceDashboardRouter() {
  const auth = useAppStore((s) => s.auth);
  const isListingOnly =
    (auth?.tenant as any)?.signupMode === 'listing_only' ||
    (auth?.tenant as any)?.listingTier === 'claimed_free';
  if (isListingOnly) {
    return (
      <Suspense fallback={<ViewLoader />}>
        <ListingProviderDashboard />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<ViewLoader />}>
      <ProviderMarketplaceDashboard />
    </Suspense>
  );
}

function UnifiedSettingsView(props: any) {
  const auth = useAppStore((s) => s.auth);
  const isStandalone = isGptFormWorkspace(auth);

  if (isChatbotlyWorkspace(auth)) return <BgosSettings />;
  if (isStandalone) {
    return <GptFormSettingsView {...props} />;
  }
  return <SettingsView {...props} />;
}

// ─── View mapping ───────────────────────────────────────────────────────────

const viewComponents: Record<string, any> = {
  // Dashboard
  dashboard: DashboardView,
  // Forms product dashboard (standalone AI Forms)
  formsDashboard: FormsDashboardView,
  formsAnalytics: FormsAnalyticsView,
  // CRM
  leads: LeadsView,
  contacts: ContactsView,
  customers: CustomersView,
  crm: CrmView,
  customer360: Customer360View,
  salesPipeline: SalesPipelineView,
  // Communication
  broadcast: BroadcastView,
  campaigns: CampaignsView,
  marketingTemplates: MarketingTemplatesView,
  omnichannel: OmnichannelView,
  whatsapp: WhatsAppView,
  liveChat: (props: any) => <OmnichannelView {...props} initialTab="visitors" />,
  smsNumbers: SmsNumbersView,
  // Automation
  workflows: WorkflowsView,
  canvas: CanvasView,
  triggers: TriggersView,
  variables: VariablesView,
  executions: ExecutionsView,
  formBuilder: FormBuilderView,
  agentStudio: ChatbotBuilderView,
  formSubmissions: FormSubmissionsView,
  formAppointments: (props: any) => <FormSubmissionsView {...props} initialTab="appointments" />,
  creatorProfile: CreatorProfileView,
  creatorOffers: CreatorOffersView,
  workflowAutomations: WorkflowAutomationsView,
  // Operations
  operations: OperationsView,
  booking: BookingView,
  scheduling: SchedulingView,
  meetingTypes: SchedulingView,
  appointmentTypes: SchedulingView,
  calendar: CalendarView,
  jobs: JobsView,
  dispatch: DispatchView,
  employees: EmployeesView,
  employeePerformance: EmployeePerformanceView,
  timesheet: TimesheetView,
  inventory: InventoryView,
  purchaseOrders: PurchaseOrdersView,
  commerce: CommerceView,
  // Finance
  quotes: QuotesView,
  quoteFlow: QuoteFlowView,
  invoices: InvoicesView,
  billing: BillingView,
  expenses: ExpensesView,
  // System
  credentials: CredentialsView,
  integrations: IntegrationsView,
  settings: UnifiedSettingsView,
  brandBrain: BrandBrainView,
  auditLogs: ReportsView,
  activityLogs: HistoryView,
  reports: ReportsView,
  notifications: NotificationsView,
  // Portals
  customerPortal: CustomerPortalView,
  employeePortal: EmployeePortalView,
  // AI & Extras
  aiAssistant: AiAssistantView,
  chatbotBuilder: ChatbotBuilderView,
  // AI Receptionist — Phase 9.8: platform-managed (Creem addon → Fieseros Vapi/Twilio → phone → deploy → activate)
  // The main sidebar "AI Receptionist" now opens the new AiReceptionistSettings wrapper, which
  // shows the onboarding wizard (if not configured) or the permanent workspace (if active).
  // No BYOK, no Vapi API key, no "Configure AI Voice" — the tenant never sees provider credentials.
  callTracker: CallTrackerView,
  aiReceptionist: AiReceptionistView,
  aiAgents: AiAgentsView,
  aiPhoneNumbers: SmsNumbersView, // redirect legacy deep links to the real phone numbers UI
  aiCallHistory: AiCallHistoryView,
  retargeting: RetargetingView,
  segments: SegmentsView,
  marketingAnalytics: MarketingAnalyticsView,
  serviceCatalog: ServiceCatalogView,
  recurringJobs: RecurringJobsView,
  communicationProviders: CommunicationProvidersView,
  reviews: ReviewsView,
  leadDiscovery: LeadDiscoveryView,
  journeyAutomation: JourneyAutomationView,
  // Marketplace — consolidated into the hub view with tabs (My Listing + Claim Business)
  marketplaceDashboard: MarketplaceHubView,
  marketplace: MarketplaceHubView,
  claimBusiness: MarketplaceHubView,
  enterprise: EnterpriseView,
  aiCampaignGenerator: AiCampaignGeneratorView,
  webviewEngine: WebviewEngineView,
  adsIntegration: AdsIntegrationView,
  knowledgeBase: KnowledgeBaseView,
  documentCenter: DocumentCenterView,
  versionHistory: VersionHistoryView,
  saasDashboard: SaaSDashboardView,
  // Audience
  groups: GroupsView,
  tags: TagsView,
  contactImports: ContactImportsView,
  contactExports: ContactExportsView,
  audienceAnalytics: AudienceAnalyticsView,
  emailCampaigns: EmailCampaignsView,
  emailProviders: EmailProvidersView,
  emailTemplates: EmailTemplatesView,
  channels: ChannelsView,
  // Template Studio
  templateStudio: TemplateStudioView,
  // Super Admin
  superadmin: SuperAdminView,
  // Help & Support Center
  helpCenter: HelpCenterView,
  helpTicketDetail: HelpCenterView,
  helpAdminTickets: HelpAdminView,
  helpAdminTicketDetail: HelpAdminView,
  helpAdminKB: HelpAdminView,
  helpAdminCategories: HelpAdminView,
  helpAdminAnnouncements: HelpAdminView,
  // Social Publishing (Engine 1)
  socialMedia: SocialMediaView,
};

// ─── Loading fallback ────────────────────────────────────────────────────────

function ViewLoader() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="size-8 animate-spin text-emerald-500" />
        <span className="text-muted-foreground text-sm">Loading view...</span>
      </div>
    </div>
  );
}

// ─── Error Boundary ──────────────────────────────────────────────────────────

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ViewErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('View component error:', error, errorInfo);
    const msg = error?.message || '';
    const isChunkError =
      msg.includes('Failed to load chunk') ||
      msg.includes('ChunkLoadError') ||
      error?.name === 'ChunkLoadError';

    if (isChunkError && typeof window !== 'undefined') {
      const lastReload = parseInt(sessionStorage.getItem('chunk_error_reload_ts') || '0', 10);
      const now = Date.now();
      // Auto-reload to fetch fresh content-hashed chunks from the latest deployment (throttled to 1 per 15s)
      if (now - lastReload > 15000) {
        sessionStorage.setItem('chunk_error_reload_ts', String(now));
        console.warn('Chunk load error detected after deployment. Auto-refreshing latest bundle...');
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      const isChunkError =
        this.state.error?.message?.includes('Failed to load chunk') ||
        this.state.error?.message?.includes('ChunkLoadError') ||
        this.state.error?.name === 'ChunkLoadError';

      return (
        <div className="flex items-center justify-center min-h-[50vh] p-4">
          <div className="flex flex-col items-center gap-4 max-w-md text-center p-6 bg-card rounded-xl border border-border shadow-xs">
            <div className="size-12 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
              <AlertTriangle className="size-6 text-amber-600" />
            </div>
            <h3 className="text-lg font-semibold text-foreground">
              {isChunkError ? 'New Version Available' : 'Something went wrong'}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {isChunkError
                ? 'The application has been updated with new features. Please reload the page to get the latest version.'
                : 'This section encountered an issue. You can try refreshing it.'}
            </p>
            {isChunkError ? (
              <Button size="sm" onClick={() => window.location.reload()} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
                <RefreshCw className="size-3.5" />
                Reload Application
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => this.setState({ hasError: false, error: null })} className="gap-2">
                <RefreshCw className="size-3.5" />
                Try Again
              </Button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Component ──────────────────────────────────────────────────────────────

interface AppLayoutProps {
  onLogout?: () => void;
}

export function AppLayout({ onLogout }: AppLayoutProps) {
  const { currentView, darkMode, setCurrentView, auth } = useAppStore();
  const createFormWizardOpen = useAppStore((s) => s.createFormWizardOpen);
  const createFormWizardInitialType = useAppStore((s) => s.createFormWizardInitialType);
  const closeCreateFormWizard = useAppStore((s) => s.closeCreateFormWizard);
  const isMobile = useIsMobile();
  const trialStatus = useTrialStatus();
  const queryClient = useQueryClient();

  const effectiveTenantId = auth.tenant?.id || auth.user?.tenantId;

  // Active Realtime Technician Emergency Distress Alert
  const [activeSosAlert, setActiveSosAlert] = useState<SosDistressAlert | null>(null);
  const dismissedAlertIdsRef = useRef<Set<string>>(new Set());

  const handleSosReceived = useCallback((payload: any) => {
    if (payload && payload.employeeName) {
      const aid = payload.alertId || `sos_${Date.now()}`;
      if (!dismissedAlertIdsRef.current.has(aid)) {
        setActiveSosAlert({
          alertId: aid,
          employeeId: payload.employeeId,
          employeeName: payload.employeeName,
          employeePhone: payload.employeePhone,
          latitude: payload.latitude,
          longitude: payload.longitude,
          mapsLink: payload.mapsLink,
          address: payload.address,
          jobId: payload.jobId,
          jobTitle: payload.jobTitle,
          customerName: payload.customerName,
          batteryLevel: payload.batteryLevel,
          emergencyNumber: payload.emergencyNumber,
          emergencyLabel: payload.emergencyLabel,
          notes: payload.notes,
          timestamp: payload.timestamp || new Date().toISOString(),
        });
      }
    }
  }, []);

  useRealtime({
    enabled: true,
    tenantId: effectiveTenantId,
    onEmployeeSos: handleSosReceived,
  });

  // High-Availability Active SOS Poller (Fires every 4s to guarantee zero missed distress signals)
  useEffect(() => {
    if (!auth.isAuthenticated) return;

    let cancelled = false;

    const checkActiveSos = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch('/api/employee/sos/active?XTransformPort=3000');
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        if (data.active && data.alert) {
          const aid = data.alert.alertId || data.alert.employeeId;
          if (!dismissedAlertIdsRef.current.has(aid)) {
            setActiveSosAlert(data.alert);
          }
        }
      } catch {
        // Non-fatal
      }
    };

    checkActiveSos();
    const interval = setInterval(checkActiveSos, 4000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [auth.isAuthenticated]);

  const handleDismissSos = useCallback(async () => {
    if (activeSosAlert) {
      dismissedAlertIdsRef.current.add(activeSosAlert.alertId);
      try {
        await fetch('/api/employee/sos/acknowledge?XTransformPort=3000', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ alertId: activeSosAlert.alertId }),
        });
      } catch {}
    }
    setActiveSosAlert(null);
  }, [activeSosAlert]);

  const handleViewSosDispatch = useCallback((alert: SosDistressAlert) => {
    handleDismissSos();
    setCurrentView('dispatch');
  }, [handleDismissSos, setCurrentView]);

  // PERF-P2: ViewCache invalidation key-prefix fix.
  // The ViewCache's DEFAULT invalidation uses `queryKey: [currentView]`,
  // but canonical query keys use ENTITY names (e.g. ['jobs','calendar',...],
  // ['customers',...]) — NOT the view ID. So for views like `calendar` and
  // `customer360`, the default invalidation was a silent NO-OP: stale data
  // persisted longer than intended (only refreshed at staleTime expiry).
  //
  // This callback maps view IDs to their canonical `qk.*` key prefixes so
  // returning to a cached view triggers a proper background refetch
  // (stale-while-revalidate). Views not in the map fall through to the
  // default `[viewId]` prefix match (which works for views whose query
  // keys DO start with the view ID, e.g. `['reports', ...]`).
  const handleViewActivate = useCallback((viewId: string) => {
    const keyMap: Record<string, ReadonlyArray<readonly (string | number | object | undefined)[]>> = {
      calendar: [qk.jobs.calendar.all(), qk.bookings.all],
      customer360: [qk.customers.all, qk.bookings.all],
      customers: [qk.customers.all],
      jobs: [qk.jobs.all],
      leads: [qk.leads.all],
      invoices: [qk.invoices.all],
      quotes: [qk.quotes.all],
      bookings: [qk.bookings.all],
      employees: [qk.employees.all],
      expenses: [qk.expenses.all],
      reports: [qk.reports.all],
      conversations: [qk.conversations.all],
      dashboard: [qk.dashboard.all],
    };
    const keys = keyMap[viewId];
    if (keys) {
      for (const key of keys) {
        queryClient.invalidateQueries({ queryKey: key, exact: false, refetchType: 'active' });
      }
    } else {
      // Fallback: default prefix match (works for views whose query keys
      // start with the view ID, e.g. 'reports' → ['reports', ...]).
      queryClient.invalidateQueries({ queryKey: [viewId], exact: false, refetchType: 'active' });
    }
  }, [queryClient]);

  // ─── Listing-only guard ──────────────────────────────────────────────────
  // Tenants with signupMode='listing_only' (or listingTier='claimed_free')
  // only have access to: marketplaceDashboard, serviceCatalog, billing,
  // helpCenter. The standalone Settings page is intentionally excluded —
  // editable business details (name/phone/email/category) now live inside the
  // "My Listing" page (ListingProviderDashboard → BusinessDetailsCard), and
  // city + marketplace-opt-in are edited in the PublicHubTab. If they somehow
  // land on a CRM view (e.g. stale currentView from a previous CRM session
  // before downgrade) or the old 'settings' view, redirect them to their
  // marketplace dashboard. This is a UI guard; the API layer enforces the
  // same restriction with 403 responses (see require-crm-tenant).
  const isSuperAdmin = !!(
    auth?.user?.isSuperAdmin ||
    auth?.user?.role === 'superadmin' ||
    auth?.user?.role === 'super_admin' ||
    (auth?.user?.role === 'admin' && !auth?.user?.tenantId)
  );

  const isListingOnlyTenant =
    !isSuperAdmin &&
    ((auth?.tenant as any)?.signupMode === 'listing_only' ||
     (auth?.tenant as any)?.listingTier === 'claimed_free');
  const listingAllowedViews = useMemo(() => new Set([
    'superadmin', 'marketplaceDashboard', 'serviceCatalog', 'billing', 'helpCenter', 'claimBusiness',
  ]), []);
  useEffect(() => {
    if (isListingOnlyTenant && !listingAllowedViews.has(currentView)) {
      setCurrentView('marketplaceDashboard');
    }
  }, [isListingOnlyTenant, currentView, setCurrentView, listingAllowedViews]);

  const appProduct = getAppProduct(auth);
  const isBgos = appProduct === 'bgos' || appProduct === 'chatbotly';
  useBgosDocumentBrand(isBgos);
  useEffect(() => {
    if (appProduct === 'bgos' || appProduct === 'chatbotly') {
      const allowed = bgosView(currentView) as ViewType;
      if (allowed !== currentView) setCurrentView(allowed);
    }
  }, [appProduct, currentView, setCurrentView]);
  const isStandaloneTenant = !auth.user?.isSuperAdmin && (appProduct === 'bos');
  const standaloneAllowedViews = useMemo(() => new Set([
    'superadmin',
    // AI Forms, Voice Agents & Creator Suite
    'formsDashboard', 'formBuilder', 'agentStudio', 'formSubmissions', 'formAppointments',
    'aiReceptionist', 'aiCallHistory', 'aiAgents', 'aiPhoneNumbers', 'omnichannel', 'workflowAutomations',
    'creatorProfile', 'creatorOffers', 'leadDiscovery', 'reviews', 'contacts', 'campaigns',
    'scheduling', 'meetingTypes', 'appointmentTypes',
    'formsAnalytics', 'chatbotBuilder',
    // Bookings, Calendar & Storefront
    'booking', 'calendar', 'commerce', 'quoteFlow', 'invoices', 'customers',
    // System & Integrations
    'integrations', 'billing', 'settings', 'notifications', 'helpCenter', 'activityLogs',
  ]), []);
  useEffect(() => {
    if (isStandaloneTenant && (!standaloneAllowedViews.has(currentView) || currentView === 'dashboard')) {
      const isChatbotly = isChatbotlyWorkspace(auth);
      setCurrentView(isChatbotly ? 'formBuilder' : 'formsDashboard');
    }
  }, [isStandaloneTenant, currentView, setCurrentView, standaloneAllowedViews, auth]);

  // Theme is handled at root level by next-themes <ThemeProvider>.

  // ─── Keep-alive view cache (Tier 2 performance fix) ─────────────────────
  // A7: The view-history logic (which views to keep mounted + display:none
  // toggling) now lives in the reusable <ViewCache> component
  // (src/components/layout/view-cache.tsx). This keeps app-layout focused on
  // the shell layout (sidebar + header + main + bottom nav) while ViewCache
  // handles the keep-alive semantics. The same ViewCache can now be applied
  // to the employee portal + customer portal layouts without duplicating
  // the ~50 lines of view-history state + synchronous adjustment logic.
  //
  // The `renderView` callback wraps each view in the app-layout's own
  // ViewErrorBoundary + Suspense (with the rich ViewLoader that has chunk-
  // error detection + reload button). ViewCache itself is boundary-agnostic.

  // Helper: render a view by ID.
  const renderView = (viewId: string) => {
    if (isBgos) {
      if (bgosView(viewId) !== viewId) return null;
      const isDemo = typeof window !== 'undefined' && window.location.search.includes('demo=true');
      if (viewId === 'dashboard') return <BgosDashboard isDemo={isDemo} initialTasks={isDemo ? undefined : []} initialActivities={isDemo ? undefined : []} />;
      if (viewId === 'leads') return <BgosLeadsWorkstation isDemo={isDemo} />;
      if (viewId === 'campaigns') return <BgosWhatsappCampaignsWorkstation />;
      if (viewId === 'orderDesk') return <BgosOrderDesk />;
      if (viewId === 'reviews') return <BgosReviewsWorkstation />;
      if (viewId === 'gbpAI') return <BgosGbpAiHub />;
      if (viewId === 'omnichannel') return <BgosOmnichannelInbox isDemo={isDemo} initialConversations={isDemo ? undefined : []} initialVisitors={isDemo ? undefined : []} />;
      if (viewId === 'liveChat') return <BgosOmnichannelInbox initialTab="visitors" isDemo={isDemo} initialConversations={isDemo ? undefined : []} initialVisitors={isDemo ? undefined : []} />;
      if (viewId === 'helpCenter' || viewId === 'helpTicketDetail') return <BgosHelpdeskWorkstation />;
      if (viewId === 'socialMedia') return <BgosSocialMarketing isDemo={isDemo} initialCampaigns={isDemo ? undefined : []} />;
      if (viewId === 'businessPage') return <BgosBusinessPageStudio />;
      if (viewId === 'billing') return <BgosSettings initialTab="billing" />;
      if (viewId === 'integrations') return <BgosSettings initialTab="integrations" />;
      if (viewId === 'settings') return <BgosSettings />;
      if (viewId === 'contacts') {
        const ContactsComp = viewComponents.contacts;
        return <div className="bgos-crm-contacts"><ContactsComp /></div>;
      }
    }
    const Component = viewComponents[viewId] || DashboardView;
    return <Component />;
  };

  // Helper: check if a view needs full-height layout (no padding).
  const isViewFullHeight = (viewId: string) =>
    viewId === 'canvas' ||
    viewId === 'omnichannel' ||
    viewId === 'dispatch' ||
    viewId === 'formBuilder' ||
    viewId === 'agentStudio' ||
    viewId === 'chatbotBuilder' ||
    viewId === 'commerce' ||
    viewId === 'quoteFlow';

  // Canvas, Omnichannel, Live Dispatch, Form Builder, Chatbot Studio, Commerce and QuoteFlow views need full-height flex layout.
  const isCanvas = currentView === 'canvas';
  const isFullHeight =
    isCanvas ||
    currentView === 'omnichannel' ||
    currentView === 'dispatch' ||
    currentView === 'formBuilder' ||
    currentView === 'agentStudio' ||
    currentView === 'chatbotBuilder' ||
    currentView === 'commerce' ||
    currentView === 'quoteFlow';

  // ─── Full-takeover console: SuperAdmin owns the entire viewport ─────────
  // The superadmin shell has its OWN top bar + left sidebar + bottom status
  // bar. Rendering the app sidebar/header/bottom-nav alongside it produces
  // a confusing "double sidebar" (two competing navigation columns with
  // overlapping group names like "Platform" and "Operations"). When the
  // superadmin console is active we hand over the full viewport to it and
  // skip the tenant app chrome entirely. The superadmin top bar exposes a
  // "Back to App" button that restores the normal tenant shell.
  const isSuperAdminConsole = currentView === 'superadmin';

  // ─── Standard App Chrome: Sidebar & Header stay visible across AI Agent Studio ──
  // The studio renders seamlessly inside the main content canvas with the sidebar intact.
  const isAgentStudioTakeover = false;

  // ─── SuperAdmin console — full-takeover (no app sidebar / header / bottom
  // nav). The console component renders its own three-panel layout. ───────
  if (isSuperAdminConsole) {
    return (
      <div className={cn('fixed inset-0 flex overflow-hidden bg-background', darkMode && 'dark')}>
        <ViewErrorBoundary>
          <Suspense fallback={<ViewLoader />}>
            <SuperAdminView />
          </Suspense>
        </ViewErrorBoundary>
        {/* Trial paywall still applies — superadmin can be locked out too. */}
        <TrialPaywallOverlay trialStatus={trialStatus} />
        {/* Realtime Emergency SOS Distress Modal */}
        <EmergencySosModal
          alert={activeSosAlert}
          onDismiss={handleDismissSos}
          onViewDispatch={handleViewSosDispatch}
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'fixed inset-0 flex overflow-hidden bg-background',
        darkMode && 'dark',
        isBgos && 'bgos-app',
      )}
    >
      {!isAgentStudioTakeover && (isBgos ? <BgosNavigation onLogout={onLogout} /> : <AppSidebar onLogout={onLogout} />)}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {!isAgentStudioTakeover && <AppHeader onLogout={onLogout} />}
        {!isAgentStudioTakeover && <PastDueBanner trialStatus={trialStatus} />}
        {!isAgentStudioTakeover && !isBgos && <TrialBanner />}

        <main
          className={cn(
            'flex-1 w-full overflow-auto animate-fade-in bg-background',
            (isFullHeight || isAgentStudioTakeover)
              ? 'flex flex-col min-h-0 p-0 overflow-hidden'
              : isMobile
                ? 'pb-[calc(4rem+env(safe-area-inset-bottom,0px))]'
                : '',
          )}
        >
          {/* ── Keep-alive view cache (A7: now uses the reusable <ViewCache>) ──
              Render ALL visited views, but only show the active one. Hidden
              views stay mounted (preserving their state + scroll position +
              data) so switching back is instant. Each view gets its own
              ErrorBoundary + Suspense so a crash in one view doesn't take
              down the others, and a slow chunk load only shows a spinner
              for the ACTIVE view (hidden views load silently).
              
              The `renderView` callback receives `isActive` so it can decide
              whether to show the Suspense loader (active) or null (hidden,
              silent load). */}
          <ViewCache
            currentView={currentView}
            isViewFullHeight={isViewFullHeight}
            onViewActivate={handleViewActivate}
            renderView={(viewId, isActive) => (
              <ViewErrorBoundary>
                <Suspense fallback={isActive ? <ViewLoader /> : null}>
                  {renderView(viewId)}
                </Suspense>
              </ViewErrorBoundary>
            )}
          />
        </main>

        {/* Mobile bottom nav — `position: fixed; bottom: 0` so it touches the
            TRUE screen bottom on iOS standalone (the `fixed inset-0` wrapper
            + `100dvh` approach does NOT reliably reach the bottom on iOS WebKit
            in standalone PWA mode, leaving a ~34px gap below the nav). The
            nav's own `paddingBottom: env(safe-area-inset-bottom)` fills the
            home-indicator zone. <main> has matching bottom padding so content
            is not hidden behind the fixed nav. Since both <main> and the nav
            use `bg-background`, the padding area is the same color as the nav
            — no visible gap when content is shorter than the viewport. */}
        {!isAgentStudioTakeover && (isBgos ? <BgosMobileNavigation /> : <MobileBottomNav onLogout={onLogout} />)}
      </div>

      {/* Web Push enrolment for tenant admins — auto-subscribes when
          permission is already granted, and shows a one-tap opt-in banner
          so the admin can enable WhatsApp-style chat alerts. Must live
          inside the tenant shell (not the superadmin takeover branch). */}
      <TenantPushManager />

      {/* Trial-expiry paywall overlay — blocks all views except 'billing'
          when the tenant's trial has expired. Forces the user to add a
          payment method via the sidebar Subscription page. */}
      <TrialPaywallOverlay trialStatus={trialStatus} />

      {/* Global UpgradeModal — triggered by clicking locked menu items */}
      <UpgradeModal />

      {/* Global Create Form or AI Agent Wizard Modal */}
      <CreateFormOrAgentModal
        open={createFormWizardOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateFormWizard();
        }}
        initialType={createFormWizardInitialType}
        onSuccess={({ formId, type, mode }) => {
          closeCreateFormWizard();
          if (mode === 'editor') {
            if (formId) {
              sessionStorage.setItem('fieseros_active_edit_form_id', formId);
            }
            if (type === 'agent') {
              sessionStorage.setItem('open_agent_studio', 'true');
            }
          } else {
            if (formId) {
              sessionStorage.setItem('fieseros_highlight_form_id', formId);
            }
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('forms:created', { detail: { formId, type, mode } }));
          }
          setCurrentView('formBuilder');
        }}
      />

      {/* Realtime Emergency SOS Distress Modal */}
      <EmergencySosModal
        alert={activeSosAlert}
        onDismiss={handleDismissSos}
        onViewDispatch={handleViewSosDispatch}
      />
    </div>
  );
}
