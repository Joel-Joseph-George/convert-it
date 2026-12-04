import type { ToolDefinition } from '../types';
import * as pdf from './pdf';
import * as image from './image';
import * as dataText from './dataText';
import * as files from './files';
import * as media from './media';

/**
 * Tools added after the core set, one file per group, so a group can be worked
 * on without touching the others. To add a tool: its entry in the group's
 * registry file, its engine or simple-tool loader in the matching
 * engines/groups or tools/instant/groups file, a custom page in tools/pages if
 * it needs one, and an icon in components/tool/icons.
 */
const GROUPS = [pdf, image, dataText, files, media];

export const GROUP_TOOLS: ToolDefinition[] = GROUPS.flatMap((g) => g.TOOLS);
export const GROUP_ENGINE_IDS: string[] = GROUPS.flatMap((g) => g.ENGINE_IDS);
