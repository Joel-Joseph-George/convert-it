import {
  PDFButton,
  PDFCheckBox,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
  StandardFonts,
  type PDFDocument,
  type PDFField,
} from 'pdf-lib';
import { EngineError } from '../types';
import { loadPdf } from './common';

/**
 * Fill PDF Form: list the fields of an AcroForm with pdf-lib, set the values
 * the user typed, and optionally flatten the form so the answers can't be
 * changed. Buttons and signature fields are listed but left alone.
 */

export type FieldKind = 'text' | 'checkbox' | 'dropdown' | 'list' | 'radio' | 'button' | 'signature';
export type FieldValue = string | boolean | string[];

export interface FormField {
  name: string;
  kind: FieldKind;
  value: FieldValue;
  /** Choices for dropdowns, lists and radio groups. */
  options: string[];
  multiline: boolean;
  multiSelect: boolean;
  maxLength?: number;
  readOnly: boolean;
  required: boolean;
  /** 0-based page of the field's first widget, if known. */
  page: number | null;
}

function kindOf(field: PDFField): FieldKind | null {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'list';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFButton) return 'button';
  if (field instanceof PDFSignature) return 'signature';
  return null;
}

function pageOf(doc: PDFDocument, field: PDFField): number | null {
  const widget = field.acroField.getWidgets()[0];
  const ref = widget?.P();
  if (ref) {
    const index = doc.getPages().findIndex((p) => p.ref === ref);
    if (index !== -1) return index;
  }
  // Some PDFs leave out /P: look for the widget in each page's annotations.
  if (!widget) return null;
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const annots = pages[i]?.node.Annots();
    if (!annots) continue;
    for (let j = 0; j < annots.size(); j++) {
      if (annots.lookup(j) === widget.dict) return i;
    }
  }
  return null;
}

function describe(doc: PDFDocument, field: PDFField): FormField | null {
  const kind = kindOf(field);
  if (!kind) return null;
  const base = {
    name: field.getName(),
    kind,
    options: [] as string[],
    multiline: false,
    multiSelect: false,
    readOnly: field.isReadOnly(),
    required: field.isRequired(),
    page: pageOf(doc, field),
  };
  if (field instanceof PDFTextField) {
    return { ...base, value: field.getText() ?? '', multiline: field.isMultiline(), maxLength: field.getMaxLength() };
  }
  if (field instanceof PDFCheckBox) return { ...base, value: field.isChecked() };
  if (field instanceof PDFDropdown) return { ...base, value: field.getSelected()[0] ?? '', options: field.getOptions() };
  if (field instanceof PDFOptionList) {
    return { ...base, value: field.getSelected(), options: field.getOptions(), multiSelect: field.isMultiselect() };
  }
  if (field instanceof PDFRadioGroup) return { ...base, value: field.getSelected() ?? '', options: field.getOptions() };
  return { ...base, value: '' };
}

/** Whether the PDF also carries an XFA (dynamic) form, which only some readers use. */
function hasXfa(doc: PDFDocument): boolean {
  const acro = doc.catalog.getAcroForm();
  return Boolean(acro?.dict.get(PDFName.of('XFA')));
}

export async function listFields(input: ArrayBuffer | Uint8Array, name?: string): Promise<{ fields: FormField[]; xfa: boolean }> {
  const doc = await loadPdf(input, name);
  // Before getForm(): pdf-lib drops the XFA form when it opens the AcroForm.
  const xfa = hasXfa(doc);
  let fields: PDFField[];
  try {
    fields = doc.getForm().getFields();
  } catch {
    throw new EngineError('FILE_CORRUPT', `The form in ${name ?? 'this PDF'} could not be read.`);
  }
  return {
    fields: fields.map((f) => describe(doc, f)).filter((f): f is FormField => f !== null),
    xfa,
  };
}

function setValue(field: PDFField, value: FieldValue): void {
  if (field instanceof PDFTextField) {
    let text = typeof value === 'string' ? value : '';
    const max = field.getMaxLength();
    if (max !== undefined && text.length > max) text = text.slice(0, max);
    if (!field.isMultiline()) text = text.replace(/\r?\n/g, ' ');
    field.setText(text || undefined);
  } else if (field instanceof PDFCheckBox) {
    if (value === true) field.check();
    else field.uncheck();
  } else if (field instanceof PDFDropdown) {
    if (typeof value === 'string' && value) field.select(value);
    else field.clear();
  } else if (field instanceof PDFOptionList) {
    const picked = (Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []).filter((v) =>
      field.getOptions().includes(v),
    );
    if (picked.length) field.select(field.isMultiselect() ? picked : picked.slice(0, 1));
    else field.clear();
  } else if (field instanceof PDFRadioGroup) {
    if (typeof value === 'string' && field.getOptions().includes(value)) field.select(value);
    else field.clear();
  }
}

/**
 * Set the fields named in `values` (others keep what they had) and save. With
 * `flatten`, the fields become plain page content.
 */
export async function fillForm(
  input: ArrayBuffer | Uint8Array,
  values: Record<string, FieldValue>,
  options: { flatten: boolean },
  name?: string,
): Promise<Uint8Array> {
  const doc = await loadPdf(input, name);
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const field of form.getFields()) {
    const fieldName = field.getName();
    if (!Object.prototype.hasOwnProperty.call(values, fieldName) || field.isReadOnly()) continue;
    const value = values[fieldName] as FieldValue;
    try {
      setValue(field, value);
      // Draw the new look now, so a character the font can't show is reported with the field's name.
      if (field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList) {
        field.updateAppearances(font);
      }
    } catch (err) {
      const msg = err instanceof Error && /WinAnsi|encode/i.test(err.message)
        ? `"${fieldName}" contains characters the form's font can't show. Use Latin letters, numbers and common symbols.`
        : `Could not fill "${fieldName}".`;
      throw new EngineError('INVALID_OPTIONS', msg);
    }
  }
  // Readers that understand XFA would show the old, empty XFA form instead of these values.
  // (getForm() already drops it; this keeps that true if pdf-lib ever stops doing so.)
  if (hasXfa(doc)) form.deleteXFA();
  if (options.flatten) {
    try {
      form.flatten();
    } catch {
      try {
        form.flatten({ updateFieldAppearances: false });
      } catch {
        throw new EngineError('CONVERSION_FAILED', 'The form was filled but could not be flattened. Save it without flattening.');
      }
    }
  } else {
    try {
      form.updateFieldAppearances(font);
    } catch {
      // Ask readers to redraw the fields themselves.
      form.acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
    }
  }
  return doc.save({ updateFieldAppearances: false });
}
