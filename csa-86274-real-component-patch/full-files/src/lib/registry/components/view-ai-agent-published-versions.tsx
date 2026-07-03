'use client';

import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Eye, ExternalLink } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@nice/cognigy-ui-component-library';
import type { PublishedMetadata } from '@/services/agentic-flow-types';
import type { CognigyProject } from '@/services/cognigy-projects-service';
import { formatCreatedOn, hasProjectAccess } from './view-ai-agent-utils';

// CSA-86274 AC-2/AC-3/AC-5: generic message — no project name. CSA-88385
// (dependent, advanced story) swaps this for a per-version message that
// interpolates `v.projectName` (already present on PublishedMetadata, so no
// new lookup is needed when that story is picked up).
const NO_ACCESS_TOOLTIP = "You don't have access to this AI Agent — ask a project owner to add you.";
// CSA-86274 AC-7: fail-open — the membership check itself couldn't complete.
const UNVERIFIED_TOOLTIP = "Couldn't verify your AI Agents access — the link may not work.";
// CSA-86274 AC-6: shown inside the dropdown when none of the versions' projects are accessible.
const NO_ACCESS_ANY = "You don't have access to any of these AI Agents.";

interface PublishedVersionsChipProps {
  versions: PublishedMetadata[];
  /**
   * The current user's AI Agents project memberships — the same list
   * `ViewAIAgent` already fetches via `fetchCognigyProjects()` to populate the
   * Project Name dropdown (CSA-86274 AC-6 in the ticket: reuse, don't refetch).
   */
  myProjects: CognigyProject[];
  /**
   * True when the membership fetch itself failed (network/API error) — NOT
   * true just because `myProjects` is empty. CSA-86274 AC-7: fail open in
   * this case rather than treating an unknown state as "no access".
   */
  membershipCheckFailed?: boolean;
}

export function PublishedVersionsChip({
  versions,
  myProjects,
  membershipCheckFailed = false,
}: Readonly<PublishedVersionsChipProps>) {
  const [open, setOpen] = useState(false);

  if (versions.length === 0) return null;

  const buttonClassName =
    "h-7 px-2 py-1 inline-flex items-center gap-1 text-sm font-normal text-[#126BCE] hover:bg-transparent hover:text-[#126BCE] [font-family:'Geist',sans-serif]";

  if (versions.length === 1) {
    const v = versions[0];
    const hasUrl = Boolean(v.cognigyAgentUrl);
    const hasAccess = hasProjectAccess(v.projectId, myProjects);

    const openLink = () => {
      if (hasUrl) window.open(v.cognigyAgentUrl, '_blank', 'noopener,noreferrer');
    };

    // AC-7: fail-open — stay enabled (still gated on hasUrl, unchanged from
    // today), but flag as unverified rather than silently disabling.
    if (membershipCheckFailed) {
      return (
        <span className="inline-flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            className={buttonClassName}
            aria-label="Open published AI agent"
            disabled={!hasUrl}
            onClick={openLink}
          >
            <ExternalLink className="h-4 w-4" />
            <span className="[font-family:'Geist',sans-serif]">Open published AI agent</span>
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
                <AlertTriangle className="h-3.5 w-3.5" />
                Unverified access
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-[300px]">{UNVERIFIED_TOOLTIP}</TooltipContent>
          </Tooltip>
        </span>
      );
    }

    // AC-2: user lacks access to this version's project → disabled + tooltip.
    // Span wrapper matches the existing empty-projects pattern in
    // view-ai-agent-header.tsx (disabled elements don't reliably fire pointer
    // events for the tooltip trigger in Chromium).
    if (hasUrl && !hasAccess) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span aria-label={NO_ACCESS_TOOLTIP}>
              <Button
                type="button"
                variant="ghost"
                className={`${buttonClassName} pointer-events-none opacity-50`}
                aria-label="Open published AI agent"
                disabled
              >
                <ExternalLink className="h-4 w-4" />
                <span className="[font-family:'Geist',sans-serif]">Open published AI agent</span>
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[300px]">{NO_ACCESS_TOOLTIP}</TooltipContent>
        </Tooltip>
      );
    }

    // AC-1: has access (or hasUrl is false, which is the existing out-of-scope
    // behavior this story doesn't change).
    return (
      <Button
        type="button"
        variant="ghost"
        className={buttonClassName}
        aria-label="Open published AI agent"
        disabled={!hasUrl}
        onClick={openLink}
      >
        <ExternalLink className="h-4 w-4" />
        <span className="[font-family:'Geist',sans-serif]">Open published AI agent</span>
      </Button>
    );
  }

  const label = `Published Versions (${versions.length})`;
  // AC-3: the trigger always renders and always opens — access is gated
  // per-row (AC-4), never at the trigger, even when no row is accessible (AC-6).
  const anyAccess = versions.some((v) => hasProjectAccess(v.projectId, myProjects));

  return (
    <span className="inline-flex items-center gap-2">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" className={buttonClassName} aria-label={label}>
            <ExternalLink className="h-4 w-4" />
            <span className="[font-family:'Geist',sans-serif]">Open published AI agent</span>
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={4} className="w-64 bg-white">
        {/* AC-6: no version's project is accessible — summary line, rows below still list every version. */}
        {!membershipCheckFailed && !anyAccess && (
          <div className="flex items-start gap-1.5 px-3 py-2 text-xs font-medium text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{NO_ACCESS_ANY}</span>
          </div>
        )}
        <DropdownMenuLabel className="text-sm [font-family:'Geist',sans-serif]">
          {label}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="h-px bg-gray-200 mx-0" />
        {versions.map((v, idx) => {
          const hasUrl = Boolean(v.cognigyAgentUrl);
          const hasAccess = hasProjectAccess(v.projectId, myProjects);
          const key = `${v.publishedDatetimeUTC}-${v.projectId}-${idx}`;

          // AC-7: fail-open row — same eye icon as today, no text label added,
          // stays clickable (still gated on hasUrl, unchanged from today).
          if (membershipCheckFailed) {
            return (
              <DropdownMenuItem
                key={key}
                disabled={!hasUrl}
                className="flex items-center justify-between gap-2 cursor-pointer px-3 py-1.5"
                onClick={() => {
                  if (hasUrl) window.open(v.cognigyAgentUrl, '_blank', 'noopener,noreferrer');
                }}
              >
                <span className="text-sm font-normal leading-3 text-[#000000] [font-family:'Geist',sans-serif]">
                  {formatCreatedOn(v.publishedDatetimeUTC)}
                </span>
                <Eye className="h-4 w-4 shrink-0 text-gray-500" />
              </DropdownMenuItem>
            );
          }

          // AC-4: no access to this row's project → disabled + tooltip. Row
          // keeps today's exact format (date + icon); the reason lives only
          // in the tooltip, not as new row text.
          if (hasUrl && !hasAccess) {
            return (
              <Tooltip key={key}>
                <TooltipTrigger asChild>
                  <span aria-label={NO_ACCESS_TOOLTIP} className="block">
                    <DropdownMenuItem
                      disabled
                      className="flex items-center justify-between gap-2 px-3 py-1.5 cursor-not-allowed"
                    >
                      <span className="text-sm font-normal leading-3 text-gray-400 [font-family:'Geist',sans-serif]">
                        {formatCreatedOn(v.publishedDatetimeUTC)}
                      </span>
                      <Eye className="h-4 w-4 shrink-0 text-gray-300" />
                    </DropdownMenuItem>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-[300px]">{NO_ACCESS_TOOLTIP}</TooltipContent>
              </Tooltip>
            );
          }

          // Has access (or hasUrl is false — existing out-of-scope behavior).
          return (
            <DropdownMenuItem
              key={key}
              disabled={!hasUrl}
              className="flex items-center justify-between gap-2 cursor-pointer px-3 py-1.5"
              onClick={() => {
                if (hasUrl) {
                  window.open(v.cognigyAgentUrl, '_blank', 'noopener,noreferrer');
                }
              }}
            >
              <span className="text-sm font-normal leading-3 text-[#000000] [font-family:'Geist',sans-serif]">
                {formatCreatedOn(v.publishedDatetimeUTC)}
              </span>
              <Eye className="h-4 w-4 shrink-0 text-gray-500" />
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
      </DropdownMenu>
      {membershipCheckFailed && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
              <AlertTriangle className="h-3.5 w-3.5" />
              Unverified access
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[300px]">{UNVERIFIED_TOOLTIP}</TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
