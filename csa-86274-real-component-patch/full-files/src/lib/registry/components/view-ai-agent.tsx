/* eslint-disable no-console */
'use client';

import { useState, useEffect, lazy, Suspense, useMemo, useCallback, useRef } from 'react';
import {
  fetchAgenticFlow,
  updateAgenticFlowAgent,
  updateAgenticFlowSkill,
  updateAgenticFlowTool,
  updateAiAgent,
  type AgenticFlowApiResponse,
} from '@/services/agentic-flow-service';
import { fetchCognigyProjects, type CognigyProject } from '@/services/cognigy-projects-service';
import { fetchCognigyConnectionVerified } from '@/services/cognigy-connection-service';
import type {
  AgentPatch,
  SkillPatch,
  ToolParameter,
  ToolPatch,
  ViewingAgentContext,
} from '@/services/agentic-flow-types';
import stateManager from '@/state/StateManager';
import { ViewAgentHeader, type AgentView } from './view-ai-agent-header';
import { ViewAgentSidebar } from './view-ai-agent-sidebar';
import { ViewAgentOverview } from './view-ai-agent-overview';
import { ViewAgentSkill } from './view-ai-agent-skill';
import { FlowViewSkeleton } from './view-ai-agent-flow-skeleton';
import { ViewAgentLoadError } from './view-ai-agent-load-error';
import { ConfirmLeaveDialog } from './shared/ConfirmLeaveDialog';
import {
  buildFlowTreeFromAgentMock,
  buildSavePayload,
  EMPTY_TEXTUAL_VIEW_ERRORS,
  findFirstErroredPanel,
  formatCreatedOn,
  formatPublishedOn,
  getLatestPublishedStatus,
  getSuccessfulPublishedVersions,
  getToolsForSkill,
  hasAnyErrors,
  hasPayloadChanges,
  validateTextualView,
  type TextualViewErrors,
} from './view-ai-agent-utils';

const FlowView = lazy(() => import('./flow-view/flow-view').then((m) => ({ default: m.FlowView })));

interface ViewAIAgentProps {
  // Intent / category name from the click site (e.g. topic card title).
  // Used for the page title; falls back to agentData.categoryTitle if absent.
  intentName?: string;
  // Intent kind from the click site. Drives the header title prefix
  // ("Category: ..." vs "Topic: ..."); falls back to "Intent: ..." when omitted.
  intentType?: import('@/services/agentic-flow-list-types').FlowIntentType;
  // flowIdentifier of the agent the user clicked in the View AI Agent dropdown.
  // Used to fetch the agent definition from the agentic-flow API.
  flowIdentifier: string;
  // Increment from the host (App.tsx) to request a silent refetch of the
  // agent definition — e.g. after a CC chat conversation result arrives.
  // Initial mount is skipped so we don't double-fetch on the first render.
  refreshNonce?: number;
  // Host's back-to-AO hook — the host/left-menu triggers it to return to the
  // AO list. NOT wired to Cancel: per CSA-83035 the textual-view Cancel
  // discards changes and stays on the page (see handleCancel/handleConfirmLeave).
  onBack: () => void;
}

export function ViewAIAgent({
  intentName,
  intentType,
  flowIdentifier,
  refreshNonce = 0,
  // Intentionally unused (underscore-prefixed) — mirrors Settings' onCancel
  // convention. The host's back navigation is never invoked from Cancel.
  onBack: _onBack,
}: Readonly<ViewAIAgentProps>) {
  const [selectedKey, setSelectedKey] = useState<string>('overview');
  const [projects, setProjects] = useState<CognigyProject[]>([]);
  // Flips to true once the Cognigy projects fetch settles (success OR failure).
  // Gates the "no projects" disabled-state in the header so we don't flash it
  // during the brief loading window before the fetch resolves.
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>('');
  // True only when the projects list is empty *because* the Cognigy API key was
  // never verified (GET /configurations → cognigy.isCognigyConnectionVerified
  // === false). Swaps the header's empty-state tooltip from "no projects" to a
  // "configure your API key" message. Stays false on a verified key, an absent
  // flag, or a failed check — those keep the default "no projects" tooltip.
  const [cognigyKeyNotConfigured, setCognigyKeyNotConfigured] = useState(false);
  // CSA-86274 AC-7: true only when the fetchCognigyProjects() call itself
  // rejected (network/API error) — NOT true just because `projects` is
  // empty. Drives the "Unverified access" fail-open state on the Open
  // published AI agent control, distinct from a genuine zero-projects result.
  const [projectsFetchFailed, setProjectsFetchFailed] = useState(false);
  const [activeView, setActiveView] = useState<AgentView>('flow');
  const [agentData, setAgentData] = useState<AgenticFlowApiResponse | null>(null);
  // Editable working copy of the fetched response. Textual-view inputs report
  // changes into this draft; on Save we diff draft vs agentData to build the
  // payload. Reset whenever a fresh response arrives.
  const [draft, setDraft] = useState<AgenticFlowApiResponse | null>(null);
  // Validation errors set on Save click and cleared per-field on edit.
  // Mirrors the flow-view edit-node pattern.
  const [fieldErrors, setFieldErrors] = useState<TextualViewErrors>(EMPTY_TEXTUAL_VIEW_ERRORS);
  // AC-9 scroll-to-first-error: when handleSave detects errors it sets the
  // flag; the effect below runs after fieldErrors (and selectedKey, if we
  // navigated to a different panel) commit, then scrolls + focuses the first
  // [aria-invalid] field in DOM order.
  const pendingErrorScrollRef = useRef(false);
  const textualScrollContainerRef = useRef<HTMLDivElement>(null);
  // AC-10: navigation-away warning. `pendingAction` is non-null while the
  // dialog is open and records WHY it was opened so the Leave path can do the
  // right follow-up — navigating back vs. switching the active view.
  // Browser-level navigation (refresh/close/browser back) is handled
  // separately via a `beforeunload` listener.
  type PendingLeaveAction = { type: 'cancel' } | { type: 'switchView'; target: AgentView };
  const [pendingAction, setPendingAction] = useState<PendingLeaveAction | null>(null);
  const showLeaveDialog = pendingAction !== null;
  // Mirrors whether a flow-view edit node currently has unsaved edits. Bubbled
  // up from FlowView so the parent can gate flow → textual navigation.
  const [flowEditDirty, setFlowEditDirty] = useState(false);
  // True while the textual-view save request is in flight. Used to disable
  // Save and to lock the leave dialog so we don't kill an in-progress request.
  const [saving, setSaving] = useState(false);
  // True from Publish click until the matching CC conversation-result arrives.
  // Disables Publish + the project dropdown and surfaces the "Publishing in
  // progress" label in the header.
  const [publishing, setPublishing] = useState(false);
  // Stores the publish prompt text we dispatched so the conversation-result
  // listener can correlate the inbound response back to this click (mirrors
  // App.tsx's createAgentPromptDetails matching).
  const publishPromptRef = useRef<string | null>(null);
  // Load-state for the initial fetchAgenticFlow. `loading` starts true so the
  // skeleton renders on first mount; flips false when the request settles.
  // `loadError` is non-null only after a rejected fetch — drives the page-variant
  // error block. `retryNonce` is incremented by the Retry button to retrigger
  // the fetch effect with the existing `cancelled` guard.
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  // Inline save-error banner state — set when updateAiAgent rejects, cleared on
  // the next save attempt or successful save.
  const [saveError, setSaveError] = useState<unknown>(null);
  // Remount key bumped only when a host-driven silent refetch (refreshNonce)
  // successfully replaces agentData. Applied to the textual-view child
  // components and FlowView so they re-initialise from the new data. This is
  // necessary because useCharCounter captures initialValue in useState and
  // never re-syncs — without the remount the inputs keep showing stale text
  // until the user manually switches views. Per-node saves and user-initiated
  // textual saves don't bump this — those flows already have the latest data
  // on screen.
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetchAgenticFlow(flowIdentifier)
      .then((response) => {
        if (cancelled) return;
        setAgentData(response);
        setFieldErrors(EMPTY_TEXTUAL_VIEW_ERRORS);
        setLoading(false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to fetch agentic flow:', error);
        setAgentData(null);
        setLoadError(error);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [flowIdentifier, retryNonce]);

  // Silent refetch driven by the host's refreshNonce prop. App.tsx increments
  // this whenever a CC conversation result arrives, so this page reflects any
  // updates produced by the host chat session without flashing the skeleton.
  // The initial-mount run is skipped so we don't double-fetch alongside the
  // primary load effect above.
  const refreshNonceFirstRunRef = useRef(true);
  useEffect(() => {
    if (refreshNonceFirstRunRef.current) {
      refreshNonceFirstRunRef.current = false;
      return;
    }
    let cancelled = false;
    fetchAgenticFlow(flowIdentifier)
      .then((response) => {
        if (cancelled) return;
        setAgentData(response);
        // Sync draft in the SAME batch as agentData. The standalone
        // draft-sync effect below also runs on agentData changes, but only
        // AFTER the next render commits — leaving textualSource pointing at
        // the stale draft during the render that consumes the new
        // dataVersion key. Mounting ViewAgentOverview with the fresh draft
        // here is what lets useCharCounter capture the refreshed values.
        setDraft(structuredClone(response));
        setFieldErrors(EMPTY_TEXTUAL_VIEW_ERRORS);
        // Force-remount the data-bound children so useCharCounter inputs and
        // FlowView pick up the refreshed values immediately — without this the
        // user has to switch tabs before edits arrive on screen.
        setDataVersion((v) => v + 1);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to refetch agentic flow after conversation result:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshNonce, flowIdentifier]);

  // Load the Cognigy projects list once on mount. The service currently
  // returns a hardcoded mock payload (see cognigy-projects-service.ts) so
  // the dropdown will always show "Autoinsights" until the backend ships.
  useEffect(() => {
    let cancelled = false;
    fetchCognigyProjects()
      .then((list) => {
        if (cancelled) return;
        setProjects(list);
        if (list.length > 0) {
          setSelectedProject((current) => current || list[0].name);
        }
        setProjectsLoaded(true);
        setProjectsFetchFailed(false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to fetch Cognigy projects:', error);
        setProjectsLoaded(true);
        // CSA-86274 AC-7: fetch failed — fail open on the access check rather
        // than treating the resulting empty `projects` array as "no access".
        setProjectsFetchFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // When the projects fetch resolves to an empty list, find out *why*: probe
  // GET /configurations for the Cognigy connection status. A confirmed
  // unverified key (false) means the real blocker is a missing API key, so the
  // header should point the user at Settings rather than ask them to create a
  // project. Verified / unknown / errored all leave the default "no projects"
  // tooltip in place. Runs only on the empty-projects transition.
  useEffect(() => {
    if (!projectsLoaded || projects.length > 0) {
      setCognigyKeyNotConfigured(false);
      return;
    }
    let cancelled = false;
    fetchCognigyConnectionVerified()
      .then((verified) => {
        if (cancelled) return;
        setCognigyKeyNotConfigured(verified === false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to check Cognigy connection status:', error);
        setCognigyKeyNotConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectsLoaded, projects.length]);

  // Keep the editable draft in lockstep with the canonical agentData.
  // Runs on: initial fetch, every flow-view per-node save (which calls
  // setAgentData via handleAgentSave/handleSkillSave/handleToolSave), and the
  // textual-view bulk save. This is what lets flow-view edits show up in
  // textual view (and re-disables its Save button) once the user switches.
  useEffect(() => {
    if (agentData) setDraft(structuredClone(agentData));
  }, [agentData]);

  useEffect(() => {
    if (!agentData) return;

    const { status, cognigyAgentUrl, latestRecord } = getLatestPublishedStatus(
      agentData.publishedMetadata
    );

    const selectedSkill = agentData.skills.find((s) => s.skillIdentifier === selectedKey) ?? null;
    const isOverview = selectedKey === 'overview' || !selectedSkill;

    const resolvedIntentName = agentData.intentName ?? intentName ?? agentData.categoryTitle ?? '';

    const context: ViewingAgentContext = {
      intentName: resolvedIntentName,
      flowIdentifier,
      activeView,
      selectedProject,
      projects: projects.map((p) => ({ projectId: p.projectId, name: p.name })),

      header: {
        categoryTitle: resolvedIntentName,
        createdBy: agentData.createdMetadata?.createdBy ?? agentData.createdBy ?? '',
        creationDate: formatCreatedOn(agentData.createdMetadata?.createdOn),
        publishedDate: formatPublishedOn(latestRecord?.publishedDatetimeUTC),
        publishedStatus: status,
        cognigyAgentUrl,
      },

      agent: agentData.agent,

      skills: agentData.skills.map((s) => ({
        skillIdentifier: s.skillIdentifier,
        skillName: s.skillName,
        skillDescription: s.skillDescription,
        skillInstructions: s.skillInstructions,
        attachedToolIds: [...s.attachedTools],
      })),

      tools: agentData.tools,

      summary: {
        totalSkills: agentData.skills.length,
        totalTools: agentData.tools.length,
        publishedProjectName: latestRecord?.projectName,
      },

      currentView: {
        panel: isOverview ? 'overview' : 'skill',
        overview: isOverview ? agentData.agent : null,
        skill:
          !isOverview && selectedSkill
            ? {
                skillIdentifier: selectedSkill.skillIdentifier,
                skillName: selectedSkill.skillName,
                skillDescription: selectedSkill.skillDescription,
                skillInstructions: selectedSkill.skillInstructions,
                tools: getToolsForSkill(selectedSkill, agentData.tools).map((t) => ({
                  toolIdentifier: t.toolIdentifier,
                  toolName: t.toolName,
                  toolDescription: t.toolDescription,
                  toolAdditionalParameters: t.toolAdditionalParameters,
                })),
              }
            : null,
      },
    };

    stateManager.set('ao.viewingAgentContext', context);
  }, [agentData, activeView, selectedKey, selectedProject, projects, intentName, flowIdentifier]);

  useEffect(() => {
    return () => {
      stateManager.set('ao.viewingAgentContext', null);
    };
  }, []);

  const flowTree = useMemo(
    () => (agentData ? buildFlowTreeFromAgentMock(agentData) : null),
    [agentData]
  );

  // CSA-83035: Cancel is disabled until dirty, so a click always means
  // "discard my changes" — open the confirm dialog. Never navigates away.
  const handleCancel = () => {
    if (!dirty) return;
    setPendingAction({ type: 'cancel' });
  };

  // AC-10 / AC-8: route view switches through the leave dialog when there are
  // unsaved edits in the SOURCE view (textual draft when leaving Textual View;
  // a flow-view edit-node draft when leaving Flow View). Clean states pass
  // through immediately in either direction.
  const handleViewChange = (target: AgentView) => {
    if (target === 'flow' && activeView === 'textual' && dirty) {
      setPendingAction({ type: 'switchView', target });
      return;
    }
    if (target === 'textual' && activeView === 'flow' && flowEditDirty) {
      setPendingAction({ type: 'switchView', target });
      return;
    }
    setActiveView(target);
  };

  const handleConfirmLeave = () => {
    const action = pendingAction;
    setPendingAction(null);
    // Reset the draft to the last saved state so discarded edits don't reappear.
    if (agentData) setDraft(structuredClone(agentData));
    setFieldErrors(EMPTY_TEXTUAL_VIEW_ERRORS);
    if (action?.type === 'switchView') {
      setActiveView(action.target);
      return;
    }
    // action.type === 'cancel': changes are discarded above; STAY on the page
    // (no onBack) — per CSA-83035: "cancel the changes and stay in the page".
    // Bump dataVersion to remount the textual-view inputs: useCharCounter caches
    // initialValue in useState and never re-syncs, so without a remount the
    // discarded edits would linger on screen even though the draft was reset.
    setDataVersion((v) => v + 1);
  };

  const handleStayOnPage = () => setPendingAction(null);

  const handleLoadRetry = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  const handlePublish = () => {
    if (publishing) return;
    // Same MFE→host channel as Create AI Agent (App.tsx MFE_CHAT_EVENT).
    // The host CC chat panel picks up the text and starts a conversation;
    // the conversation-result listener below flips publishing back off when
    // the matching response arrives.
    const title = agentData?.intentName ?? intentName ?? agentData?.categoryTitle ?? '';
    const kind = agentData?.intentType ?? intentType;
    const text = `Publish AI agent for ${kind} - ${title} to Project ${selectedProject}`;
    publishPromptRef.current = text;
    setPublishing(true);
    window.dispatchEvent(new CustomEvent('analytics:mfe:chat-message', { detail: { text } }));
  };

  // Listen for the host's conversation-result event and clear the publishing
  // flag when the inbound prompt matches what we dispatched. App.tsx has its
  // own listener for the same event (used for refreshNonce + create-agent
  // matching) — both can coexist because the events are broadcast.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && detail.prompt === publishPromptRef.current) {
        publishPromptRef.current = null;
        setPublishing(false);
      }
    };
    window.addEventListener('analytics:host:conversation-result', handler);
    return () => window.removeEventListener('analytics:host:conversation-result', handler);
  }, []);

  // dirty signal — drives the Save button's disabled state. Re-derived on every
  // render from a draft-vs-agentData diff so editing back to the original value
  // flips the button off again (parity with flow-view's edit nodes).
  const savePayload = useMemo(
    () => (agentData && draft ? buildSavePayload(agentData, draft) : null),
    [agentData, draft]
  );
  const dirty = savePayload ? hasPayloadChanges(savePayload) : false;

  const handleSave = useCallback(async () => {
    if (!agentData || !draft || !savePayload || saving) return;
    const errors = validateTextualView(draft);
    setFieldErrors(errors);
    if (hasAnyErrors(errors)) {
      const target = findFirstErroredPanel(errors, draft);
      if (target !== null) setSelectedKey(target);
      pendingErrorScrollRef.current = true;
      return;
    }
    if (!hasPayloadChanges(savePayload)) {
      console.log('Textual view save payload (no changes):', savePayload);
      return;
    }
    console.log('Textual view save payload:', savePayload);
    try {
      setSaving(true);
      const updated = await updateAiAgent(flowIdentifier, savePayload);
      setAgentData(updated);
      setFieldErrors(EMPTY_TEXTUAL_VIEW_ERRORS);
      setSaveError(null);
    } catch (err) {
      console.error('Textual view save failed:', err);
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }, [agentData, draft, savePayload, flowIdentifier, saving]);

  const handleSaveRetry = useCallback(() => {
    void handleSave();
  }, [handleSave]);

  // AC-9: after Save sets fieldErrors (and possibly selectedKey), wait for
  // the DOM to commit, then scroll the first invalid field into view and
  // focus it. The ref guard ensures we only run on a save-triggered transition,
  // not on every per-field error-clear during typing.
  useEffect(() => {
    if (!pendingErrorScrollRef.current) return;
    pendingErrorScrollRef.current = false;
    const container = textualScrollContainerRef.current ?? document;
    const firstInvalid = container.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!firstInvalid) return;
    firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
    firstInvalid.focus({ preventScroll: true });
  }, [fieldErrors, selectedKey]);

  // AC-10: warn on browser-level navigation (refresh, close, browser back via
  // history nav) while there are unsaved changes. Modern browsers ignore the
  // returnValue string and show their own generic prompt — but setting it is
  // required to trigger the prompt at all.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const clearAgentError = useCallback((field: keyof TextualViewErrors['agent']) => {
    setFieldErrors((prev) =>
      prev.agent[field] ? { ...prev, agent: { ...prev.agent, [field]: undefined } } : prev
    );
  }, []);

  const clearSkillError = useCallback(
    (skillIdentifier: string, field: keyof TextualViewErrors['skills'][string]) => {
      setFieldErrors((prev) => {
        const skillErrs = prev.skills[skillIdentifier];
        if (!skillErrs || !skillErrs[field]) return prev;
        const nextSkillErrs = { ...skillErrs, [field]: undefined };
        return { ...prev, skills: { ...prev.skills, [skillIdentifier]: nextSkillErrs } };
      });
    },
    []
  );

  const clearToolError = useCallback(
    (toolIdentifier: string, field: 'toolName' | 'toolDescription') => {
      setFieldErrors((prev) => {
        const toolErrs = prev.tools[toolIdentifier];
        if (!toolErrs || !toolErrs[field]) return prev;
        const nextToolErrs = { ...toolErrs, [field]: undefined };
        return { ...prev, tools: { ...prev.tools, [toolIdentifier]: nextToolErrs } };
      });
    },
    []
  );

  const clearToolParamError = useCallback((toolIdentifier: string, paramIndex: number) => {
    setFieldErrors((prev) => {
      const toolErrs = prev.tools[toolIdentifier];
      const paramDescriptions = toolErrs?.paramDescriptions;
      if (!paramDescriptions || !paramDescriptions[paramIndex]) return prev;
      const nextParamDescriptions = { ...paramDescriptions };
      delete nextParamDescriptions[paramIndex];
      const nextToolErrs = {
        ...toolErrs,
        paramDescriptions: Object.keys(nextParamDescriptions).length
          ? nextParamDescriptions
          : undefined,
      };
      return { ...prev, tools: { ...prev.tools, [toolIdentifier]: nextToolErrs } };
    });
  }, []);

  const handleAgentFieldChange = useCallback(
    (field: 'agentName' | 'agentIdentifier' | 'agentInstructions', value: string) => {
      setDraft((prev) => (prev ? { ...prev, agent: { ...prev.agent, [field]: value } } : prev));
      if (field === 'agentInstructions') clearAgentError('agentInstructions');
    },
    [clearAgentError]
  );

  const handlePersonaNameChange = useCallback(
    (value: string) => {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              agent: {
                ...prev.agent,
                attachedPersona: prev.agent.attachedPersona
                  ? { ...prev.agent.attachedPersona, personaName: value }
                  : { personaIdentifier: '', personaName: value },
              },
            }
          : prev
      );
      clearAgentError('personaName');
    },
    [clearAgentError]
  );

  const handleSkillFieldChange = useCallback(
    (
      skillIdentifier: string,
      field: 'skillName' | 'skillDescription' | 'skillInstructions',
      value: string
    ) => {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              skills: prev.skills.map((s) =>
                s.skillIdentifier === skillIdentifier ? { ...s, [field]: value } : s
              ),
            }
          : prev
      );
      clearSkillError(skillIdentifier, field);
    },
    [clearSkillError]
  );

  const handleToolFieldChange = useCallback(
    (toolIdentifier: string, field: 'toolName' | 'toolDescription', value: string) => {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              tools: prev.tools.map((t) =>
                t.toolIdentifier === toolIdentifier ? { ...t, [field]: value } : t
              ),
            }
          : prev
      );
      clearToolError(toolIdentifier, field);
    },
    [clearToolError]
  );

  const handleToolParameterChange = useCallback(
    (toolIdentifier: string, paramIndex: number, field: 'name' | 'description', value: string) => {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              tools: prev.tools.map((t) =>
                t.toolIdentifier === toolIdentifier
                  ? {
                      ...t,
                      toolAdditionalParameters: t.toolAdditionalParameters.map(
                        (p: ToolParameter, i: number) =>
                          i === paramIndex ? { ...p, [field]: value } : p
                      ),
                    }
                  : t
              ),
            }
          : prev
      );
      if (field === 'description') clearToolParamError(toolIdentifier, paramIndex);
    },
    [clearToolParamError]
  );

  const handleAgentSave = useCallback(
    async (patch: AgentPatch) => {
      const updated = await updateAgenticFlowAgent(flowIdentifier, patch);
      setAgentData(updated);
    },
    [flowIdentifier]
  );

  const handleSkillSave = useCallback(
    async (skillIdentifier: string, patch: SkillPatch) => {
      const updated = await updateAgenticFlowSkill(flowIdentifier, skillIdentifier, patch);
      setAgentData(updated);
    },
    [flowIdentifier]
  );

  const handleToolSave = useCallback(
    async (toolIdentifier: string, patch: ToolPatch) => {
      const updated = await updateAgenticFlowTool(flowIdentifier, toolIdentifier, patch);
      setAgentData(updated);
    },
    [flowIdentifier]
  );

  const publishedInfo = agentData ? getLatestPublishedStatus(agentData.publishedMetadata) : null;
  const publishedVersions = agentData
    ? getSuccessfulPublishedVersions(agentData.publishedMetadata)
    : [];
  const headerStatus = publishedInfo?.status ?? 'Draft';
  // Title fields — prefer the values the API now returns on the agentic-flow
  // response (`intentName`, `intentType`, `linkedCategoryName`) and fall back
  // to the props from the click site / legacy `categoryTitle` for backwards
  // compatibility with mock data.
  const headerIntentName = agentData?.intentName ?? intentName ?? agentData?.categoryTitle ?? '';
  const headerIntentType = agentData?.intentType ?? intentType;
  const flowTitle = headerIntentName
    ? `${headerIntentType ?? 'Intent'}: ${headerIntentName}`
    : undefined;
  // Source of truth for the textual view is the draft (so unsaved edits survive
  // panel switches). Falls back to agentData while the draft snapshot is being
  // initialised on first render.
  const textualSource = draft ?? agentData;
  const selectedSkill = textualSource?.skills.find((s) => s.skillIdentifier === selectedKey);

  return (
    <div className="bg-gray-50 flex flex-col h-full overflow-hidden">
      <ViewAgentHeader
        categoryTitle={headerIntentName}
        intentType={headerIntentType}
        titleLoading={loading}
        createdBy={agentData?.createdMetadata?.createdBy ?? agentData?.createdBy ?? ''}
        creationDate={formatCreatedOn(agentData?.createdMetadata?.createdOn)}
        publishedDate={formatPublishedOn(publishedInfo?.latestRecord?.publishedDatetimeUTC)}
        status={headerStatus}
        publishedVersions={publishedVersions}
        projectOptions={projects.map((p) => p.name)}
        selectedProject={selectedProject}
        onSelectProject={setSelectedProject}
        projectsLoading={!projectsLoaded}
        noProjectsAvailable={projectsLoaded && projects.length === 0}
        cognigyKeyNotConfigured={cognigyKeyNotConfigured}
        publishing={publishing}
        onCancel={handleCancel}
        onPublish={handlePublish}
        onSave={handleSave}
        saveDisabled={!dirty || saving}
        cancelDisabled={!dirty || saving}
        saving={saving}
        activeView={activeView}
        onViewChange={handleViewChange}
        myProjects={projects}
        membershipCheckFailed={projectsFetchFailed}
      />

      {saveError != null && loadError == null && (
        <ViewAgentLoadError
          variant="inline"
          title="Changes could not be saved. Please try again."
          onRetry={handleSaveRetry}
          retrying={saving}
        />
      )}

      <div ref={textualScrollContainerRef} className="flex-1 min-h-0 overflow-y-auto">
        {loading && (
          <div className="h-full w-full">
            <FlowViewSkeleton />
          </div>
        )}
        {!loading && loadError != null && (
          <ViewAgentLoadError
            variant="page"
            title="Couldn't load data."
            subtitle="Try again"
            onRetry={handleLoadRetry}
          />
        )}
        {!loading &&
          loadError == null &&
          agentData &&
          (activeView === 'textual' ? (
            textualSource && (
              <div className="bg-[#f9fafb] min-h-full">
                <div className="max-w-7xl mx-auto px-6 pt-[28px] pb-6 flex gap-8">
                  <ViewAgentSidebar
                    skills={textualSource.skills}
                    selectedKey={selectedKey}
                    onSelect={setSelectedKey}
                  />

                  <div className="flex-1 min-w-0">
                    {selectedKey === 'overview' && (
                      <ViewAgentOverview
                        key={`overview-${dataVersion}`}
                        meta={textualSource.agent}
                        errors={fieldErrors.agent}
                        onPersonaNameChange={handlePersonaNameChange}
                        onAgentInstructionsChange={(v) =>
                          handleAgentFieldChange('agentInstructions', v)
                        }
                      />
                    )}
                    {selectedSkill && (
                      <ViewAgentSkill
                        key={`${selectedSkill.skillIdentifier}-${dataVersion}`}
                        skill={selectedSkill}
                        skillTools={getToolsForSkill(selectedSkill, textualSource.tools)}
                        skillErrors={fieldErrors.skills[selectedSkill.skillIdentifier]}
                        toolErrorsByIdentifier={fieldErrors.tools}
                        onSkillNameChange={(v) =>
                          handleSkillFieldChange(selectedSkill.skillIdentifier, 'skillName', v)
                        }
                        onSkillDescriptionChange={(v) =>
                          handleSkillFieldChange(
                            selectedSkill.skillIdentifier,
                            'skillDescription',
                            v
                          )
                        }
                        onSkillInstructionsChange={(v) =>
                          handleSkillFieldChange(
                            selectedSkill.skillIdentifier,
                            'skillInstructions',
                            v
                          )
                        }
                        onToolNameChange={(toolId, v) =>
                          handleToolFieldChange(toolId, 'toolName', v)
                        }
                        onToolDescriptionChange={(toolId, v) =>
                          handleToolFieldChange(toolId, 'toolDescription', v)
                        }
                        onToolParameterChange={handleToolParameterChange}
                      />
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="h-full w-full">
              <Suspense fallback={<FlowViewSkeleton />}>
                {flowTree && (
                  <FlowView
                    key={`flow-${dataVersion}`}
                    flowTree={flowTree}
                    title={flowTitle}
                    onAgentSave={handleAgentSave}
                    onSkillSave={handleSkillSave}
                    onToolSave={handleToolSave}
                    onEditDirtyChange={setFlowEditDirty}
                  />
                )}
              </Suspense>
            </div>
          ))}
      </div>

      {/* AC-10 / CSA-83035: confirmation dialog. A textual-view Cancel uses the
          "Cancel Changes?" variant (discard-and-stay); a dirty view-switch uses
          the "Leave without saving?" variant. */}
      <ConfirmLeaveDialog
        open={showLeaveDialog}
        variant={pendingAction?.type === 'cancel' ? 'cancel' : 'navigate'}
        onStay={handleStayOnPage}
        onConfirm={handleConfirmLeave}
      />
    </div>
  );
}
