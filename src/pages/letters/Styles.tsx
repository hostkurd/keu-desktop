import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { Button, Checkbox, Chip, Segmented, SelectField, Spinner, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { useToast } from '../../ui/popups';
import { useSaver } from '../settingsSave';
import { LetterSheet, type SheetData } from './LetterSheet';
import { Card, headOf, ImageTile, LetterheadFields, Prop, ReadOnlyBar } from './Offices';
import { errorOf, fontFamily, LETTER_FONTS, STYLE_OPTIONS_DEFAULT, type LetterFont, type LetterHead, useOffices, useStyles, type LetterStyle, type StyleDesign, type StyleOptions } from './letters';
import { useLetterText } from './text';

type Form = { name: string; name_en: string; design: StyleDesign; options: StyleOptions };
const formOf = (s: LetterStyle): Form => ({ name: s.name, name_en: s.name_en ?? '', design: s.design, options: { ...STYLE_OPTIONS_DEFAULT, ...s.options } });
const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);

/** A colour box with its #hex code beside it. */
function ColourField({ value, onValue, disabled }: { value: string; onValue: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="ls-colour">
      <input type="color" value={value} onChange={(e) => onValue(e.target.value)} disabled={disabled} />
      <TextField ltr value={value} onValue={(v) => /^#[0-9a-f]{0,6}$/i.test(v) && onValue(v)} disabled={disabled} />
    </div>
  );
}

/**
 * Settings › Letters › Styles: the page designs letters are printed with
 * (Khalat 2026-12-19). A style is a built-in design with its own colours,
 * logo, header lines, side band and footer. "Default" is the current look
 * and stays; more styles can be added and one made the default. A template
 * may name its own style, and a letter may change it before it is issued.
 */
export function StylesPage() {
  const l = useLetterText();
  const { lang, number, t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const styles = useStyles().data;
  const head = useOffices().data?.find((o) => o.key === 'head');
  const ro = !can('letters.templates');
  const [sel, setSel] = useState<number | null>(null);
  const cur = styles?.find((s) => s.id === sel) ?? styles?.find((s) => s.is_default) ?? styles?.[0];
  const [f, setF] = useState<Form | null>(null);
  useEffect(() => { if (cur) setF(formOf(cur)); }, [cur?.id, cur]);
  const dirty = !!f && !!cur && !same(f, formOf(cur));
  // The head office letterhead: one for every style.
  const [h, setH] = useState<LetterHead | null>(null);
  useEffect(() => { if (head) setH(headOf(head)); }, [head]);
  const headDirty = !!h && !!head && JSON.stringify(h) !== JSON.stringify(headOf(head));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['letter-styles'] });
  useSaver(ro || !f || !cur ? null : {
    dirty: dirty || headDirty,
    valid: f.name.trim() !== '',
    undo: () => { setF(formOf(cur)); if (head) setH(headOf(head)); },
    save: async () => {
      if (headDirty) {
        await api.put('/letter-offices/head', h);
        await Promise.all([queryClient.invalidateQueries({ queryKey: ['letter-offices'] }), queryClient.invalidateQueries({ queryKey: ['letter-numbering'] })]);
      }
      if (dirty) { await api.put(`/letter-styles/${cur.id}`, f); await refresh(); }
    },
  });
  if (!styles || !cur || !f) return <Spinner />;
  const set = (c: Partial<Form>) => setF({ ...f, ...c });
  const opt = (c: Partial<StyleOptions>) => setF({ ...f, options: { ...f.options, ...c } });
  const nameOf = (s: LetterStyle) => (lang === 'en' ? s.name_en || s.name : s.name);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await refresh(); } catch (e) { toast(errorOf(e, t('error')), 'bad'); } };
  const add = (from: LetterStyle) => act(async () => {
    const r = await api.post<Single<LetterStyle>>('/letter-styles', { copy_of: from.id, name: `${from.name} 2`, name_en: from.name_en ? `${from.name_en} 2` : null });
    setSel(r.data.id);
  });
  const band = f.design === 'band' || f.design === 'plain';
  const isBand = f.design === 'band';
  const o = f.options;
  const sample: SheetData = {
    number: `${new Date().getFullYear()}/0154`, date: new Date().toISOString().slice(0, 10),
    recipient: lang === 'en' ? 'All engineering bureaus' : 'سەرجەم نووسینگە ئەندازیارییەکان', subject: lang === 'en' ? 'Design and plan checking contracts' : 'گرێبەستی دیزاین و چێک کردنەوە',
    body: `<p>${l('ltStyleSampleBody')}</p>`, copies_to: [lang === 'en' ? 'General file' : 'دۆسیەی گشتی'], signer: head?.manager ?? null, language: lang === 'en' ? 'en' : 'ku',
    status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: null, images: true, head: h,
  };
  const preview: LetterStyle = { ...cur, name: f.name, design: f.design, options: o };
  return (
    <div className="ls-page">
      <div className="ls-form">
        {ro && <ReadOnlyBar />}
        <Card fold="style-list" icon="image" title={l('ltStyleList')} hint={l('ltStyleListHint')}
          extra={!ro && <Button size="sm" icon="plus" onClick={() => void add(cur)} disabled={dirty}>{l('ltStyleNew')}</Button>}>
          <div className="of-list st-list">
            {styles.map((s) => (
              <button key={s.id} type="button" className={`of-row ${s.id === cur.id ? 'on' : ''}`} onClick={() => !dirty && setSel(s.id)} disabled={dirty && s.id !== cur.id}>
                <span className={`st-swatch ${s.design}`} style={{ ['--c' as string]: s.design === 'classic' ? '#0b5cad' : s.options.color }} />
                <span className="col grow" style={{ gap: 2 }}>
                  <b>{nameOf(s)}</b>
                  <span className="muted small">{l(s.design === 'band' ? 'ltDesignBand' : s.design === 'plain' ? 'ltDesignPlain' : 'ltDesignClassic')}</span>
                </span>
                {s.is_default && <Chip tone="ok">{l('ltStyleDefaultChip')}</Chip>}
                {s.system && <Chip>{l('ltStyleBuiltIn')}</Chip>}
                <span className="muted small" style={{ minWidth: 120, textAlign: 'end' }}>{l('ltStyleUsedBy').replace('{t}', number(s.templates)).replace('{n}', number(s.letters))}</span>
              </button>
            ))}
          </div>
          {!ro && (
            <div className="row" style={{ gap: 6 }}>
              <Button size="sm" icon="star" disabled={cur.is_default || dirty} onClick={() => void act(() => api.put(`/letter-styles/${cur.id}/default`, {}))}>{l('ltStyleMakeDefault')}</Button>
              <Button size="sm" icon="copy" disabled={dirty} onClick={() => void add(cur)}>{l('ltStyleDuplicate')}</Button>
              <span className="grow" />
              {!cur.system && (
                <Button size="sm" icon="trash" disabled={cur.is_default || cur.templates + cur.letters > 0} title={cur.templates + cur.letters > 0 ? l('ltStyleInUse') : undefined}
                  onClick={() => void act(async () => { await api.delete(`/letter-styles/${cur.id}`); setSel(null); })}>{l('ltStyleDelete')}</Button>
              )}
            </div>
          )}
        </Card>

        <Card fold="style-general" icon="edit" title={l('ltStyleGeneral')}>
          <Prop label={l('ltStyleName')}>
            <TextField value={f.name} onValue={(v) => set({ name: v })} disabled={ro || cur.system} placeholder="کوردی" />
            <TextField ltr value={f.name_en} onValue={(v) => set({ name_en: v })} disabled={ro || cur.system} placeholder="English" />
          </Prop>
          <Prop label={l('ltStyleDesign')}>
            <div className="ls-one">
              <Segmented value={f.design} onValue={(v) => set({ design: v })} options={[
                { value: 'classic', label: l('ltDesignClassic') },
                { value: 'band', label: l('ltDesignBand') },
                { value: 'plain', label: l('ltDesignPlain') },
              ]} />
            </div>
          </Prop>
          {!band && <div className="st-note"><Icon name="info" size={15} /><span>{l('ltStyleClassicNote')}</span></div>}
        </Card>

        {h && (
          <Card fold="style-letterhead" icon="building" title={l('ltHeadLetterhead')} hint={l('ltHeadLetterheadHint')}>
            <LetterheadFields f={h} set={(c) => setH({ ...h, ...c })} website disabled={ro} />
          </Card>
        )}

        <Card fold="style-fonts" icon="letter" title={l('ltFonts')} hint={l('ltFontsHint')}>
          {([['font_all', 'ltFontAll'], ['font_head', 'ltFontHead'], ['font_title', 'ltFontTitle'], ['font_body', 'ltFontBody'], ['font_sign', 'ltFontSign']] as const).map(([key, label]) => {
            const v = o[key];
            const shown = fontFamily(v) ?? (key === 'font_all' ? null : fontFamily(o.font_all)) ?? 'var(--font)';
            const noBold = v !== '' && LETTER_FONTS.find((x) => x.key === v)?.bold === false;
            return (
              <Prop key={key} label={l(label)} top>
                <SelectField value={v} onValue={(x) => opt({ [key]: x as LetterFont })} disabled={ro}
                  options={[
                    { value: '', label: key === 'font_all' ? l('ltFontAppDefault') : l('ltFontSameAsAll') },
                    ...LETTER_FONTS.filter((x) => key !== 'font_all' || x.key !== 'vazirmatn').map((x) => ({ value: x.key, label: x.name })),
                  ]} />
                <div className="st-font-sample" style={{ fontFamily: shown }}>
                  <span>{l('ltFontSample')}</span>
                  {noBold && <span className="st-font-warn">{l('ltFontNoBold')}</span>}
                </div>
              </Prop>
            );
          })}
        </Card>

        {band && <>
          <Card fold="style-colours" icon="image" title={l('ltStyleColours')}>
            <Prop label={l('ltStyleColour')}><ColourField value={o.color} onValue={(v) => opt({ color: v })} disabled={ro} /></Prop>
            {isBand && <Prop label={l('ltStyleColour2')}><ColourField value={o.color2} onValue={(v) => opt({ color2: v })} disabled={ro} /></Prop>}
            <Prop label={l('ltStyleLogo')} top>
              <div className="ls-one row" style={{ gap: 16, alignItems: 'flex-start' }}>
                <ImageTile label={l('ltStyleLogoHint')} value={o.logo} onValue={(v) => opt({ logo: v })} disabled={ro} />
                <div className="ls-checks" style={{ paddingTop: 24 }}>
                  <Checkbox label={l('ltStyleWatermark')} checked={o.watermark} onValue={(v) => opt({ watermark: v })} disabled={ro} />
                </div>
              </div>
            </Prop>
          </Card>

          <Card fold="style-header" icon="doc" title={l('ltStyleHeader')} hint={l('ltStyleHeaderHint')}>
            <Prop label={l('ltStyleOrgKu')}><TextField value={o.org_ku} onValue={(v) => opt({ org_ku: v })} disabled={ro} fieldClass="ls-one" /></Prop>
            <Prop label={l('ltStyleOrgAr')}><TextField value={o.org_ar} onValue={(v) => opt({ org_ar: v })} disabled={ro} fieldClass="ls-one" /></Prop>
            <Prop label={l('ltStyleDept')}><TextField value={o.dept_ku} onValue={(v) => opt({ dept_ku: v })} disabled={ro} fieldClass="ls-one" /></Prop>
            <Prop label={l('ltStyleOrgEn')}><TextField ltr value={o.org_en} onValue={(v) => opt({ org_en: v })} disabled={ro} fieldClass="ls-one" /></Prop>
            <Prop label={l('ltStyleCorner')} top>
              <TextField value={o.corner} onValue={(v) => opt({ corner: v })} disabled={ro} placeholder="کوردی" hint={l('ltStyleCornerHint')} />
              <TextField ltr value={o.corner_en} onValue={(v) => opt({ corner_en: v })} disabled={ro} placeholder="English" />
            </Prop>
          </Card>

          {isBand && <Card fold="style-band" icon="sidebar" title={l('ltStyleBand')}
            extra={<Checkbox label={l('ltStyleBandShow')} checked={o.band} onValue={(v) => opt({ band: v })} disabled={ro} />}>
            {o.band && <Prop label={l('ltStyleBandText')}><TextField ltr value={o.band_text} onValue={(v) => opt({ band_text: v })} disabled={ro} fieldClass="ls-one" /></Prop>}
          </Card>}

          <Card fold="style-footer" icon="list" title={l('ltStyleFooter')}>
            <Prop label={l('ltStyleFooterLine')}><TextField ltr value={o.footer} onValue={(v) => opt({ footer: v })} disabled={ro} fieldClass="ls-one" hint={l(isBand ? 'ltStyleFooterHint' : 'ltStyleFooterHintPlain')} /></Prop>
          </Card>

          <Card fold="style-text" icon="letter" title={l('ltStyleText')}>
            <Prop label={l('ltStyleSize')}>
              <div className="ls-short"><Segmented value={o.size} onValue={(v) => opt({ size: v })} options={[{ value: 'normal', label: l('ltSizeNormal') }, { value: 'large', label: l('ltSizeLarge') }]} /></div>
            </Prop>
          </Card>
        </>}
      </div>
      <aside className="ls-preview">
        <div className="row" style={{ gap: 8, minHeight: 30 }}><b className="small grow">{l('ltPreview')}</b><span className="muted small">{nameOf(preview) || '…'}</span></div>
        <div className="ls-sheet"><LetterSheet data={sample} scale={0.43} style={preview} /></div>
      </aside>
    </div>
  );
}
