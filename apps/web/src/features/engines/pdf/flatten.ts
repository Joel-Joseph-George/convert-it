import { EngineError } from '../types';
import { loadPdf } from './common';

/** Flatten PDF Form: filled-in fields become ordinary page content that can't be changed. */

export async function flattenForm(
  input: ArrayBuffer | Uint8Array,
  name = 'This PDF',
): Promise<{ bytes: Uint8Array; fieldCount: number }> {
  const doc = await loadPdf(input, name);
  const form = doc.getForm();
  const fieldCount = form.getFields().length;
  if (fieldCount === 0) {
    throw new EngineError('NO_FORM', `${name} has no form fields, so there is nothing to flatten.`);
  }
  try {
    form.flatten();
  } catch {
    // Some fields can't have their look redrawn (odd fonts); keep the look the PDF already has.
    try {
      form.flatten({ updateFieldAppearances: false });
    } catch (err) {
      throw new EngineError('CONVERSION_FAILED', `Could not flatten the form in ${name}: ${(err as Error).message}`);
    }
  }
  return { bytes: await doc.save(), fieldCount };
}
