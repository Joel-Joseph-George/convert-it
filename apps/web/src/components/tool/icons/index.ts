import type { LucideIcon } from 'lucide-react';
import { ICONS as pdf } from './pdf';
import { ICONS as image } from './image';
import { ICONS as dataText } from './dataText';
import { ICONS as files } from './files';
import { ICONS as media } from './media';

export const GROUP_ICONS: Record<string, LucideIcon> = { ...pdf, ...image, ...dataText, ...files, ...media };
