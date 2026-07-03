import { format } from 'date-fns';
import type {
  AgenticFlowApiResponse,
  AgentMeta,
  PublishedMetadata,
  Skill,
  Tool,
  ToolParameter,
} from '@/services/agentic-flow-types';
import type { CognigyProject } from '@/services/cognigy-projects-service';
import type { AgentFlowNode } from './flow-view/flow-view-types';

export type DisplayStatus = 'Published' | 'Failed' | 'Draft';

/**
 * CSA-86274 AC-1 (access-determination logic): a published version is
 * accessible to the current user iff its project is present in the set of
 * AI Agents projects the user belongs to. Matches by `projectId`, not
 * `projectName` — names aren't guaranteed unique/stable. Evaluated
 * independently per version, since a single agent can be published across
 * several different projects.
 */
export function hasProjectAccess(projectId: string, myProjects: CognigyProject[]): boolean {
  return myProjects.some((p) => p.projectId === projectId);
}

/**
 * Format an ISO 8601 datetime string (e.g. createdMetadata.createdOn) into
 * the View AI Agent header's display format: "Oct 30, 2025  4:24 PM".
 * Returns "" for undefined / empty / unparseable input so callers can pass
 * the result straight to a header prop without null-checks.
 */
export function formatCreatedOn(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return format(date, 'MMM d, yyyy  h:mm a');
}

export function formatPublishedOn(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return format(date, 'MMM d, yyyy  h:mm a');
}

export interface LatestPublishedResult {
  status: DisplayStatus;
  cognigyAgentUrl?: string;
  latestRecord?: PublishedMetadata;
}

export function getLatestPublishedStatus(metadata: PublishedMetadata[]): LatestPublishedResult {
  // Ignore failed publish attempts entirely — only successful publishes
  // contribute to the displayed status. If no successes exist (empty array
  // or all-failed), the agent is treated as Draft.
  const successful = metadata.filter((m) => m.status === 'success');
  if (successful.length === 0) return { status: 'Draft' };

  // Sort by publishedDatetimeUTC desc, treating empty strings as oldest.
  const sorted = [...successful].sort((a, b) => {
    if (!a.publishedDatetimeUTC && !b.publishedDatetimeUTC) return 0;
    if (!a.publishedDatetimeUTC) return 1;
    if (!b.publishedDatetimeUTC) return -1;
    return b.publishedDatetimeUTC.localeCompare(a.publishedDatetimeUTC);
  });

  const latest = sorted[0];
  return {
    status: 'Published',
    cognigyAgentUrl: latest.cognigyAgentUrl || undefined,
    latestRecord: latest,
  };
}

/**
 * Returns every `status === 'success'` entry from `metadata`, sorted by
 * `publishedDatetimeUTC` descending (newest first). Records with an empty
 * `publishedDatetimeUTC` are placed last. The input array is not mutated.
 *
 * Used by `<PublishedVersionsChip>` to render the popover list. Failed
 * entries are intentionally excluded — mirrors `getLatestPublishedStatus`.
 */
export function getSuccessfulPublishedVersions(metadata: PublishedMetadata[]): PublishedMetadata[] {
  const successful = metadata.filter((m) => m.status === 'success');
  return [...successful].sort((a, b) => {
    if (!a.publishedDatetimeUTC && !b.publishedDatetimeUTC) return 0;
    if (!a.publishedDatetimeUTC) return 1;
    if (!b.publishedDatetimeUTC) return -1;
    return b.publishedDatetimeUTC.localeCompare(a.publishedDatetimeUTC);
  });
}

export function getToolsForSkill(skill: Skill, allTools: Tool[]): Tool[] {
  const byId = new Map(allTools.map((t) => [t.toolIdentifier, t]));
  return skill.attachedTools.map((id) => byId.get(id)).filter((t): t is Tool => Boolean(t));
}

export function buildFlowTreeFromAgentMock(
  data: Pick<AgenticFlowApiResponse, 'agent' | 'tools' | 'skills'>
): AgentFlowNode {
  const toolsById = new Map(data.tools.map((t) => [t.toolIdentifier, t]));

  const skillNodes: AgentFlowNode[] = data.skills.map((skill) => ({
    id: skill.skillIdentifier,
    name: skill.skillName,
    type: 'skill',
    skill,
    children: skill.attachedTools
      .map((id) => toolsById.get(id))
      .filter((t): t is Tool => Boolean(t))
      .map((tool) => ({
        id: `${skill.skillIdentifier}::${tool.toolIdentifier}`,
        name: tool.toolName,
        type: 'tool' as const,
        tool,
      })),
  }));

  const totalTools = data.skills.reduce((sum, s) => sum + s.attachedTools.length, 0);

  return {
    id: data.agent.agentIdentifier,
    name: data.agent.agentName,
    type: 'agent',
    personaName: data.agent.attachedPersona?.personaName ?? '',
    agentName: data.agent.agentName,
    agentIdentifier: data.agent.agentIdentifier,
    agentInstructions: data.agent.agentInstructions,
    totalSkills: data.skills.length,
    totalTools,
    children: skillNodes,
  };
}

export interface AgentSaveDiff {
  agentName?: string;
  agentIdentifier?: string;
  agentInstructions?: string;
  attachedPersona?: { personaIdentifier: string; personaName: string };
}

export interface SkillSaveDiff {
  skillIdentifier: string;
  skillName?: string;
  skillDescription?: string;
  skillInstructions?: string;
  attachedTools?: string[];
}

export interface ToolSaveDiff {
  toolIdentifier: string;
  toolName?: string;
  toolDescription?: string;
  toolAdditionalParameters?: ToolParameter[];
}

export interface TextualViewSavePayload {
  agent: AgentSaveDiff;
  skills: SkillSaveDiff[];
  tools: ToolSaveDiff[];
}

function diffAgent(original: AgentMeta, draft: AgentMeta): AgentSaveDiff {
  const diff: AgentSaveDiff = {};
  if (original.agentName !== draft.agentName) diff.agentName = draft.agentName;
  if (original.agentIdentifier !== draft.agentIdentifier) {
    diff.agentIdentifier = draft.agentIdentifier;
  }
  if (original.agentInstructions !== draft.agentInstructions) {
    diff.agentInstructions = draft.agentInstructions;
  }
  const originalPersonaName = original.attachedPersona?.personaName ?? '';
  const draftPersonaName = draft.attachedPersona?.personaName ?? '';
  if (originalPersonaName !== draftPersonaName) {
    diff.attachedPersona = {
      personaIdentifier:
        draft.attachedPersona?.personaIdentifier ??
        original.attachedPersona?.personaIdentifier ??
        '',
      personaName: draftPersonaName,
    };
  }
  return diff;
}

function diffSkill(original: Skill, draft: Skill): SkillSaveDiff | null {
  const diff: SkillSaveDiff = { skillIdentifier: draft.skillIdentifier };
  let changed = false;
  if (original.skillName !== draft.skillName) {
    diff.skillName = draft.skillName;
    changed = true;
  }
  if (original.skillDescription !== draft.skillDescription) {
    diff.skillDescription = draft.skillDescription;
    changed = true;
  }
  if (original.skillInstructions !== draft.skillInstructions) {
    diff.skillInstructions = draft.skillInstructions;
    changed = true;
  }
  const sameTools =
    original.attachedTools.length === draft.attachedTools.length &&
    original.attachedTools.every((id, i) => id === draft.attachedTools[i]);
  if (!sameTools) {
    diff.attachedTools = [...draft.attachedTools];
    changed = true;
  }
  return changed ? diff : null;
}

function paramsEqualAt(a: ToolParameter, b: ToolParameter): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.type === b.type &&
    a.fillingMode === b.fillingMode &&
    a.required === b.required
  );
}

function diffParameters(
  original: ToolParameter[],
  draft: ToolParameter[]
): ToolParameter[] | undefined {
  // Compare by position (this is how the textual-view UI renders them).
  // Include only the params whose fields actually changed; if the length
  // itself changed, any added/removed rows are treated as changes too.
  const changed: ToolParameter[] = [];
  const maxLen = Math.max(original.length, draft.length);
  for (let i = 0; i < maxLen; i++) {
    const orig = original[i];
    const next = draft[i];
    if (!next) continue; // removed row — current UI can't remove, so just skip
    if (!orig || !paramsEqualAt(orig, next)) {
      changed.push({ ...next });
    }
  }
  return changed.length > 0 ? changed : undefined;
}

function diffTool(original: Tool, draft: Tool): ToolSaveDiff | null {
  const diff: ToolSaveDiff = { toolIdentifier: draft.toolIdentifier };
  let changed = false;
  if (original.toolName !== draft.toolName) {
    diff.toolName = draft.toolName;
    changed = true;
  }
  if (original.toolDescription !== draft.toolDescription) {
    diff.toolDescription = draft.toolDescription;
    changed = true;
  }
  const changedParams = diffParameters(
    original.toolAdditionalParameters,
    draft.toolAdditionalParameters
  );
  if (changedParams) {
    diff.toolAdditionalParameters = changedParams;
    changed = true;
  }
  return changed ? diff : null;
}

/**
 * Builds a save payload shaped like the fetch-agentic-flow response, but
 * containing ONLY the fields the user edited. Skills and tools that were not
 * edited are omitted; entries that ARE edited keep their identifier so the
 * backend (and the human reading the console log) can locate them.
 */
export function buildSavePayload(
  original: AgenticFlowApiResponse,
  draft: AgenticFlowApiResponse
): TextualViewSavePayload {
  const originalSkills = new Map(original.skills.map((s) => [s.skillIdentifier, s]));
  const originalTools = new Map(original.tools.map((t) => [t.toolIdentifier, t]));

  const skills = draft.skills
    .map((d) => {
      const orig = originalSkills.get(d.skillIdentifier);
      return orig ? diffSkill(orig, d) : null;
    })
    .filter((s): s is SkillSaveDiff => s !== null);

  const tools = draft.tools
    .map((d) => {
      const orig = originalTools.get(d.toolIdentifier);
      return orig ? diffTool(orig, d) : null;
    })
    .filter((t): t is ToolSaveDiff => t !== null);

  return {
    agent: diffAgent(original.agent, draft.agent),
    skills,
    tools,
  };
}

export function hasPayloadChanges(payload: TextualViewSavePayload): boolean {
  return (
    Object.keys(payload.agent).length > 0 || payload.skills.length > 0 || payload.tools.length > 0
  );
}

// --- Validation ----------------------------------------------------------
// Mirrors the per-field rules used by the flow-view edit nodes:
//   agent-edit-node:  persona + instructions required
//   skill-edit-node:  name required + [a-z0-9-] regex + unique across skills,
//                     description + instructions required
//   tool-edit-node:   name required + unique across tools, description required,
//                     each parameter description required

export interface AgentFieldErrors {
  personaName?: string;
  agentInstructions?: string;
}

export interface SkillFieldErrors {
  skillName?: string;
  skillDescription?: string;
  skillInstructions?: string;
}

export interface ToolFieldErrors {
  toolName?: string;
  toolDescription?: string;
  paramDescriptions?: Record<number, string>;
}

export interface TextualViewErrors {
  agent: AgentFieldErrors;
  skills: Record<string, SkillFieldErrors>;
  tools: Record<string, ToolFieldErrors>;
}

const SKILL_NAME_PATTERN = /^[a-z0-9-]+$/;

export function validateTextualView(draft: AgenticFlowApiResponse): TextualViewErrors {
  const agent: AgentFieldErrors = {};
  const personaName = draft.agent.attachedPersona?.personaName ?? '';
  if (!personaName.trim()) agent.personaName = 'Persona name is required';
  if (!draft.agent.agentInstructions.trim()) {
    agent.agentInstructions = 'Agent instructions are required';
  }

  const skills: Record<string, SkillFieldErrors> = {};
  draft.skills.forEach((s, idx) => {
    const errs: SkillFieldErrors = {};
    const trimmedName = s.skillName.trim();
    if (!trimmedName) {
      errs.skillName = 'Skill name is required';
    } else if (!SKILL_NAME_PATTERN.test(trimmedName)) {
      errs.skillName = 'Only lowercase alphanumeric characters and hyphens allowed';
    } else {
      const duplicate = draft.skills.some(
        (other, otherIdx) => otherIdx !== idx && other.skillName.trim() === trimmedName
      );
      if (duplicate) errs.skillName = 'Skill name must be unique across all skills in this agent';
    }
    if (!s.skillDescription.trim()) errs.skillDescription = 'Description is required';
    if (!s.skillInstructions.trim()) errs.skillInstructions = 'Instructions are required';
    if (Object.keys(errs).length > 0) skills[s.skillIdentifier] = errs;
  });

  const tools: Record<string, ToolFieldErrors> = {};
  draft.tools.forEach((t, idx) => {
    const errs: ToolFieldErrors = {};
    const trimmedName = t.toolName.trim();
    if (!trimmedName) {
      errs.toolName = 'Tool name is required';
    } else {
      const duplicate = draft.tools.some(
        (other, otherIdx) => otherIdx !== idx && other.toolName.trim() === trimmedName
      );
      if (duplicate) errs.toolName = 'Tool name must be unique across all tools in this agent';
    }
    if (!t.toolDescription.trim()) errs.toolDescription = 'Tool description is required';
    const paramDescriptions: Record<number, string> = {};
    t.toolAdditionalParameters.forEach((p, pIdx) => {
      if (!p.description.trim()) paramDescriptions[pIdx] = 'Parameter description is required';
    });
    if (Object.keys(paramDescriptions).length > 0) errs.paramDescriptions = paramDescriptions;
    if (Object.keys(errs).length > 0) tools[t.toolIdentifier] = errs;
  });

  return { agent, skills, tools };
}

export function hasAnyErrors(errors: TextualViewErrors): boolean {
  if (Object.keys(errors.agent).length > 0) return true;
  if (Object.keys(errors.skills).length > 0) return true;
  for (const toolErrs of Object.values(errors.tools)) {
    if (toolErrs.toolName || toolErrs.toolDescription) return true;
    if (toolErrs.paramDescriptions && Object.keys(toolErrs.paramDescriptions).length > 0) {
      return true;
    }
  }
  return false;
}

export const EMPTY_TEXTUAL_VIEW_ERRORS: TextualViewErrors = {
  agent: {},
  skills: {},
  tools: {},
};

function toolHasErrors(t: ToolFieldErrors | undefined): boolean {
  return Boolean(
    t &&
    (t.toolName ||
      t.toolDescription ||
      (t.paramDescriptions && Object.keys(t.paramDescriptions).length > 0))
  );
}

/**
 * AC-9: returns the sidebar key (`'overview'` or a `skillIdentifier`) of the
 * first panel that contains a validation error. Walks the draft in display
 * order:
 *   1. Agent overview (any agent-level error)
 *   2. Each skill, in array order (skill errors OR any of its attached tools)
 *
 * Tools are surfaced under their first owning skill so navigation always lands
 * on a visible panel. Returns null when there are no errors.
 */
export function findFirstErroredPanel(
  errors: TextualViewErrors,
  draft: AgenticFlowApiResponse
): string | null {
  if (Object.keys(errors.agent).length > 0) return 'overview';
  for (const skill of draft.skills) {
    const skillErrs = errors.skills[skill.skillIdentifier];
    if (skillErrs && Object.keys(skillErrs).length > 0) return skill.skillIdentifier;
    for (const toolId of skill.attachedTools) {
      if (toolHasErrors(errors.tools[toolId])) return skill.skillIdentifier;
    }
  }
  return null;
}
