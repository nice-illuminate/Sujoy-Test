'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@nice/cognigy-ui-component-library';
import { cn } from '@/lib/utils';

const NO_PROJECTS_TOOLTIP =
  'No projects exist in AI Agents. Please create a project before publishing.';
const API_KEY_NOT_CONFIGURED_TOOLTIP =
  'API key is not configured. Go to Automation Opportunities → Settings to add your Cognigy API key.';
import type { DisplayStatus } from './view-ai-agent-utils';
import type { FlowIntentType } from '@/services/agentic-flow-list-types';
import type { PublishedMetadata } from '@/services/agentic-flow-types';
import type { CognigyProject } from '@/services/cognigy-projects-service';
import { PublishedVersionsChip } from './view-ai-agent-published-versions';

export type AgentView = 'flow' | 'textual';

interface ViewAgentHeaderProps {
  categoryTitle: string;
  /** Intent kind for the title prefix. When omitted the header falls back to "Intent: ...". */
  intentType?: FlowIntentType;
  /** True while the agent definition is still loading. Replaces the "Intent: ..."
   * title with a skeleton placeholder so we don't flash a bare prefix before the
   * real name arrives. */
  titleLoading?: boolean;
  createdBy: string;
  creationDate: string;
  publishedDate?: string;
  status: DisplayStatus;
  projectOptions: string[];
  selectedProject: string;
  onSelectProject: (value: string) => void;
  /** True after the Cognigy projects fetch resolves to an empty list.
   * Disables the project dropdown and the Publish AI Agent button, and
   * surfaces a tooltip on the Publish button explaining the empty state. */
  noProjectsAvailable?: boolean;
  /** When true (alongside noProjectsAvailable), swaps the empty-state tooltip to
   * point the user at Settings to configure the Cognigy API key — used when the
   * projects list is empty because the key was never verified, rather than
   * because no projects exist. */
  cognigyKeyNotConfigured?: boolean;
  /** True while the Cognigy projects list is still being fetched.
   * Keeps the Publish button and project dropdown disabled until the response
   * arrives, preventing a publish attempt against a not-yet-loaded project. */
  projectsLoading?: boolean;
  /** True while a publish request is in flight — disables the Publish button
   * so duplicate clicks can't fan out into multiple POSTs. */
  publishing?: boolean;
  onCancel: () => void;
  onPublish: () => void;
  /** Fired when the Save button in textual view is clicked. When omitted, Save stays disabled. */
  onSave?: () => void;
  /** Forces Save into the disabled state even when onSave is wired (e.g. no dirty fields). */
  saveDisabled?: boolean;
  /** Disables the Cancel button (textual view) — true until there are unsaved changes. */
  cancelDisabled?: boolean;
  /** True while a save request is in flight — flips Save's label to "Saving…" (matches flow view). */
  saving?: boolean;
  activeView: AgentView;
  onViewChange: (view: AgentView) => void;
  publishedVersions: PublishedMetadata[];
  /**
   * CSA-86274: the current user's AI Agents project memberships — the same
   * list already fetched to populate `projectOptions` above, reused here to
   * gate the "Open published AI agent" control per version's project.
   */
  myProjects: CognigyProject[];
  /** CSA-86274 AC-7: true when the memberships fetch itself failed (fail open). */
  membershipCheckFailed?: boolean;
}

// All status badges use the project's blue chip styling. Failed keeps red
// because it's an error indicator. The explicit hover/focus overrides keep the
// chip the same color regardless of pointer state (the library's secondary
// variant otherwise flips to neutral-200 on hover, and its focus-visible ring
// is primary-100 — that's the "sometimes blue, sometimes purple" the user saw).
const BLUE_CHIP_CLASS =
  'bg-[#E5F2FF] text-[#126BCE] border-transparent hover:bg-[#E5F2FF] focus-visible:ring-[#126BCE]/20 focus-visible:border-[#126BCE]';
const STATUS_VARIANT: Record<DisplayStatus, 'default' | 'secondary' | 'outline'> = {
  Published: 'outline',
  Draft: 'outline',
  Failed: 'outline',
};
const STATUS_CLASS: Record<DisplayStatus, string> = {
  Published: BLUE_CHIP_CLASS,
  Failed: 'border-red-500 text-red-600 bg-red-50 hover:bg-red-50',
  Draft: BLUE_CHIP_CLASS,
};

export function ViewAgentHeader({
  categoryTitle,
  intentType,
  titleLoading = false,
  createdBy,
  creationDate,
  publishedDate,
  status,
  projectOptions,
  selectedProject,
  onSelectProject,
  noProjectsAvailable = false,
  cognigyKeyNotConfigured = false,
  projectsLoading = false,
  publishing = false,
  onCancel,
  onPublish,
  onSave,
  saveDisabled,
  cancelDisabled,
  saving,
  activeView,
  onViewChange,
  publishedVersions,
  myProjects,
  membershipCheckFailed = false,
}: Readonly<ViewAgentHeaderProps>) {
  const showPublishedDate = status === 'Published' && Boolean(publishedDate);
  const titlePrefix = intentType ?? 'Intent';
  const emptyStateTooltip = cognigyKeyNotConfigured
    ? API_KEY_NOT_CONFIGURED_TOOLTIP
    : NO_PROJECTS_TOOLTIP;

  return (
    <div className="flex-shrink-0 bg-white border-b border-[#E5E7EB] flex flex-col gap-3 sm:gap-4 items-start pt-[32px] px-[32px] w-full pb-4">
      <div className="w-full">
        {/* Title + actions row — 16px gap to project section.
            Flow/Textual View tablist lives in the metadata row below; only
            textual-mode Cancel/Save live up here now.
            min-h-9 reserves the Cancel/Save button height in flow view too,
            so the header doesn't jump when switching between views. */}
        <div className="flex items-center justify-between gap-4 mb-4 min-h-9">
          {titleLoading ? (
            <div
              data-testid="view-agent-title-skeleton"
              role="status"
              aria-label="Loading agent title"
              className="h-7 w-80 max-w-full rounded bg-gray-200 animate-pulse"
            />
          ) : (
            <h1 className="text-3xl font-semibold leading-[2.375rem] tracking-[-0.005rem] m-0 page-title-gradient font-['Geist',sans-serif]">
              {titlePrefix}: {categoryTitle}
            </h1>
          )}
          {activeView === 'textual' && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="h-9 text-sm"
                disabled={cancelDisabled}
                onClick={onCancel}
              >
                Cancel
              </Button>
              <Button
                variant="default"
                className="h-9 text-sm"
                disabled={!onSave || saveDisabled}
                onClick={onSave}
              >
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          )}
        </div>

        {/* Project dropdown row — 24px gap to metadata row */}
        <div className="mb-[16px]">
          <span
            style={{ fontWeight: 500 }}
            className="block text-sm !leading-5 tracking-normal text-[#000000] [font-family:'Geist',sans-serif] mb-2"
          >
            Project Name:
          </span>
          <div className="flex items-center gap-4">
            <Select
              value={selectedProject}
              onValueChange={onSelectProject}
              disabled={projectsLoading || noProjectsAvailable || publishing}
            >
              <SelectTrigger aria-label="Project Name" className="w-[324px] h-9 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projectOptions.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {noProjectsAvailable && !projectsLoading ? (
              <Tooltip>
                {/* Span wrapper is required so the tooltip fires on hover/focus —
                    native disabled buttons don't dispatch pointer events in
                    Chromium, which would otherwise suppress Radix's tooltip. */}
                <TooltipTrigger asChild>
                  <span aria-label={emptyStateTooltip}>
                    <Button
                      variant="outline"
                      className="h-9 text-sm pointer-events-none"
                      onClick={onPublish}
                      disabled
                    >
                      Publish AI Agent
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent
                  className="max-w-[320px]"
                  style={
                    {
                      '--color-foreground': 'var(--neutral-800)',
                      '--color-background': 'var(--neutral-0)',
                    } as React.CSSProperties
                  }
                >
                  {emptyStateTooltip}
                </TooltipContent>
              </Tooltip>
            ) : (
              <Button
                variant="outline"
                className="h-9 text-sm"
                onClick={onPublish}
                disabled={projectsLoading || publishing}
              >
                {publishing ? (
                  <span className="flex items-center gap-2">
                    {/* aria-hidden so the spinner doesn't double up the
                        button's accessible name (the visible text already
                        says "Publishing in progress"). */}
                    <span aria-hidden="true" className="flex items-center">
                      <Spinner size="sm" />
                    </span>
                    Publishing in progress
                  </span>
                ) : (
                  'Publish AI Agent'
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Metadata row — 24px total gap below: mb-2 (8) stacks with the
            parent container's pb-4 (16) to land at 24px.
            Created-By etc. on the left; Flow / Textual View tablist on the right. */}
        <div className="flex items-center justify-between text-sm mb-2 gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* Group 1: Created By + Creation Date + trailing separator — stays on one line */}
            <span className="flex items-center gap-3 shrink-0">
              <span>
                <span
                  style={{ fontWeight: 500 }}
                  className="text-sm !leading-5 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                >
                  Created By:{' '}
                </span>
                <span
                  style={{ fontWeight: 400 }}
                  className="text-sm leading-3 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                >
                  {createdBy}
                </span>
              </span>
              <span aria-hidden="true" className="text-gray-300">
                |
              </span>
              <span>
                <span
                  style={{ fontWeight: 500 }}
                  className="text-sm !leading-5 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                >
                  Creation Date:{' '}
                </span>
                <span
                  style={{ fontWeight: 400 }}
                  className="text-sm leading-3 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                >
                  {creationDate}
                </span>
              </span>
              <span aria-hidden="true" className="text-gray-300">
                |
              </span>
            </span>

            {/* Group 2: Status + PublishedVersionsChip — wraps to next row when space is tight */}
            <span className="flex items-center gap-4 shrink-0">
              <span className="flex items-center gap-2">
                <span
                  style={{ fontWeight: 500 }}
                  className="text-sm !leading-5 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                >
                  Status:
                </span>
                <Badge
                  variant={STATUS_VARIANT[status]}
                  className={cn(
                    "text-sm font-medium [font-family:'Geist',sans-serif]",
                    STATUS_CLASS[status]
                  )}
                >
                  {status}
                </Badge>
                {showPublishedDate && (
                  <span
                    style={{ fontWeight: 400 }}
                    className="text-sm leading-3 tracking-normal text-[#000000] [font-family:'Geist',sans-serif]"
                  >
                    {publishedDate}
                  </span>
                )}
              </span>
              <PublishedVersionsChip
                versions={publishedVersions}
                myProjects={myProjects}
                membershipCheckFailed={membershipCheckFailed}
              />
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Agent view"
            className="inline-flex items-center w-[196px] h-9 rounded-md border border-gray-200 bg-white p-0.5 gap-0.5 shrink-0"
          >
            {(['flow', 'textual'] as const).map((view) => {
              const isActive = activeView === view;
              return (
                <button
                  key={view}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onViewChange(view)}
                  className={cn(
                    "flex-1 h-full px-4 py-2 rounded-md text-xs font-medium leading-4 whitespace-nowrap flex items-center justify-center gap-2 transition-colors [font-family:'Geist',sans-serif]",
                    isActive
                      ? 'border border-[#126BCE] bg-[#E5F2FF] text-[#126BCE]'
                      : 'border border-transparent text-gray-700 hover:bg-gray-50'
                  )}
                >
                  {view === 'flow' ? 'Flow View' : 'Textual View'}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
