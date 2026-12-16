import * as React from 'react';
import { agendaColumns, bulletFontSize, slideMedia, type EditSlide, type Theme } from 'doc-to-slides';

export type PreviewView =
  | { kind: 'cover'; title: string; subtitle: string }
  | { kind: 'agenda'; items: string[] }
  | { kind: 'slide'; slide: EditSlide };

const hex = (c: string): string => `#${c}`;
// The .pptx is 13.333 in wide: lay the preview out in the same inches, as a
// share of the container's width (cqw), so it matches at any size.
const inch = (n: number): string => `${(n / 13.333) * 100}cqw`;
const pt = (n: number): string => inch(n / 72);

function SlideTitle({ text, theme }: { text: string; theme: Theme }): React.ReactElement {
  return (
    <>
      <p
        style={{ position: 'absolute', left: inch(0.6), right: inch(0.6), top: inch(0.45), height: inch(1), display: 'flex', alignItems: 'center', fontSize: pt(30), fontWeight: 700, color: hex(theme.title), lineHeight: 1.1, overflow: 'hidden' }}
      >
        {text}
      </p>
      <div style={{ position: 'absolute', left: inch(0.6), top: inch(1.5), width: inch(0.9), height: inch(0.06), background: hex(theme.accent) }} />
    </>
  );
}

/** A 16:9 picture of the slide, laid out like the .pptx. */
export function SlidePreview({ view, theme }: { view: PreviewView; theme: Theme }): React.ReactElement {
  const frame: React.CSSProperties = { containerType: 'inline-size', background: hex(theme.background) };
  const box = 'relative aspect-video w-full overflow-hidden rounded-btn border border-border shadow-sm';

  if (view.kind === 'cover') {
    return (
      <div className={box} style={frame} role="img" aria-label={`Title slide: ${view.title}`}>
        <div style={{ position: 'absolute', left: inch(0.6), top: inch(3.05), width: inch(1.2), height: inch(0.08), background: hex(theme.accent) }} />
        <p style={{ position: 'absolute', left: inch(0.6), top: inch(3.25), right: inch(0.6), fontSize: pt(40), fontWeight: 700, color: hex(theme.title), lineHeight: 1.15 }}>
          {view.title || 'Presentation'}
        </p>
        {view.subtitle.trim() && (
          <p style={{ position: 'absolute', left: inch(0.6), top: inch(4.9), right: inch(0.6), fontSize: pt(20), color: hex(theme.text), lineHeight: 1.2 }}>{view.subtitle}</p>
        )}
      </div>
    );
  }

  if (view.kind === 'agenda') {
    const cols = agendaColumns(view.items);
    let n = 0;
    return (
      <div className={box} style={frame} role="img" aria-label="Agenda slide">
        <SlideTitle text="Agenda" theme={theme} />
        <div style={{ position: 'absolute', left: inch(0.6), right: inch(0.6), top: inch(1.75), display: 'grid', gridTemplateColumns: `repeat(${cols.length}, 1fr)`, gap: inch(0.4) }}>
          {cols.map((col, ci) => (
            <ol key={ci} style={{ fontSize: pt(view.items.length > 10 ? 18 : 22), color: hex(theme.text), lineHeight: 1.25 }}>
              {col.map((item) => (
                <li key={item} style={{ marginBottom: pt(14) }}>
                  {++n}.&nbsp; {item}
                </li>
              ))}
            </ol>
          ))}
        </div>
      </div>
    );
  }

  const { slide } = view;
  const { image, table } = slideMedia(slide);
  const bullets = slide.bullets.map((b) => b.trim()).filter(Boolean);
  const hasMedia = Boolean(image || table);
  const textRight = hasMedia ? 0.6 * 2 + 4.6 : 0.6;
  const mediaLeft = bullets.length ? 13.333 - 0.6 - 4.6 : 0.6;

  return (
    <div className={box} style={frame} role="img" aria-label={`Slide preview: ${slide.title}`}>
      <SlideTitle text={slide.title} theme={theme} />
      {bullets.length > 0 && (
        <ul
          style={{ position: 'absolute', left: inch(0.6), right: inch(textRight), top: inch(1.75), bottom: inch(0.5), overflow: 'hidden', fontSize: pt(bulletFontSize(bullets, hasMedia)), color: hex(theme.text), lineHeight: 1.25, listStyle: 'disc', paddingLeft: '1.2em' }}
        >
          {bullets.map((b, i) => (
            <li key={i} style={{ marginBottom: pt(12) }}>
              {b}
            </li>
          ))}
        </ul>
      )}
      {image && (
        <img
          src={image.src}
          alt={image.alt}
          style={{ position: 'absolute', left: inch(mediaLeft), top: inch(1.75), height: inch(5.25), width: `calc(100cqw - ${inch(mediaLeft + 0.6)})`, objectFit: 'contain' }}
        />
      )}
      {!image && table && (
        <table
          style={{ position: 'absolute', left: inch(mediaLeft), right: inch(0.6), top: inch(1.75), fontSize: pt(bullets.length ? 12 : 16), color: hex(theme.text), borderCollapse: 'collapse' }}
        >
          <tbody>
            {table.rows.map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    style={{ border: `1px solid ${hex(theme.text)}`, padding: '0.3em 0.5em', ...(ri === 0 ? { background: hex(theme.accent), color: hex(theme.background), fontWeight: 700 } : {}) }}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
