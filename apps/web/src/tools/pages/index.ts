import type { CustomPages } from './types';
import { PAGES as pdf } from './pdf';
import { PAGES as image } from './image';
import { PAGES as dataText } from './dataText';
import { PAGES as files } from './files';
import { PAGES as media } from './media';

/** Custom pages of the grouped tools (registry entries with customPage: true). */
export const GROUP_PAGES: CustomPages = { ...pdf, ...image, ...dataText, ...files, ...media };
