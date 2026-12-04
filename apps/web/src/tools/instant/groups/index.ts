import type { InstantTool } from '../types';
import { LOADERS as pdf } from './pdf';
import { LOADERS as image } from './image';
import { LOADERS as dataText } from './dataText';
import { LOADERS as files } from './files';
import { LOADERS as media } from './media';

export const GROUP_INSTANT_LOADERS: Record<string, () => Promise<InstantTool>> = {
  ...pdf,
  ...image,
  ...dataText,
  ...files,
  ...media,
};
