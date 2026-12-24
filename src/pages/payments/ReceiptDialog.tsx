import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Payment } from '../../lib/types';
import { Button, Segmented } from '../../ui/controls';
import { Dialog } from '../../ui/popups';
import { PrintArea, printNow } from '../../ui/print';
import { timeOf } from './common';

const COPIES_KEY = 'keu.receiptCopies';
const PAPER_KEY = 'keu.receiptPaper';

/**
 * The printed receipt. It is always in Kurdish (the union's paper), with
 * small English labels, whatever language the app is in.
 */
export function Receipt({ p }: { p: Payment }) {
  const lookups = useLookups();
  const number = (v: string) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(v));
  const type = lookups.list('payment-types').find((e) => e.id === p.type_id)?.name_ku ?? '';
  const forText = [
    type,
    p.project_name ? `${p.project_code} «${p.project_name}»` : p.years && p.years.length > 1 ? `ساڵانی ${p.years.join('، ')}` : p.for_year ? `ساڵی ${p.for_year}` : '',
    p.installment_no ? `قیستی ${p.installment_no}` : '',
  ].filter(Boolean).join(' · ');
  const payer = p.payer === 'bureau' ? `نووسینگەی ${p.payer_name ?? ''}` : `ئەندازیار ${p.payer_name ?? ''}`;
  return (
    <div className="receipt">
      <div className="receipt-head">
        <span className="receipt-logo">KEU</span>
        <div className="col grow">
          <b style={{ fontSize: 16 }}>یەکێتی ئەندازیارانی کوردستان</b>
          <span style={{ color: '#475467', fontSize: 11.5, direction: 'ltr', textAlign: 'right' }}>Kurdistan Engineers Union</span>
        </div>
        <div className="col" style={{ alignItems: 'flex-start' }}>
          <span style={{ color: '#475467', fontSize: 11.5 }}>وەسڵی وەرگرتن · Receipt</span>
          <span className="receipt-no">№ {p.receipt_no ?? '—'}</span>
        </div>
      </div>
      <div style={{ paddingTop: 4 }}>
        <div className="receipt-line"><span>ڕێکەوت<small>Date</small></span><b><span className="ltr">{p.paid_on}{timeOf(p) && p.created_at.startsWith(p.paid_on) ? ` · ${timeOf(p)}` : ''}</span></b></div>
        <div className="receipt-line"><span>وەرگیرا لە<small>Received from</small></span><b>{payer} · <span className="ltr">{p.payer_no}</span></b></div>
        {p.paid_by_name && <div className="receipt-line"><span>هێنەری پارە<small>Handed in by</small></span><b>{p.paid_by_name}</b></div>}
        <div className="receipt-line"><span>بڕ<small>Amount</small></span><b><span className="ltr" style={{ fontSize: 17 }}>{number(p.amount)} {p.currency}</span></b></div>
        <div className="receipt-line"><span>بۆ<small>For</small></span><b>{forText}</b></div>
        {p.note && <div className="receipt-line"><span>تێبینی<small>Note</small></span><b style={{ fontWeight: 400 }}>{p.note}</b></div>}
      </div>
      <div className="receipt-sign">
        <span>واژووی وەرگر: ...........................<br />{p.created_by_name ?? ''}</span>
        <span>واژووی پارەدەر: ...........................</span>
      </div>
      {p.voided && <div className="receipt-void">هەڵوەشاوە · VOID</div>}
    </div>
  );
}

export function ReceiptDialog({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const { t } = useI18n();
  const [paper, setPaper] = useState<'A5' | 'A4'>(() => (localStorage.getItem(PAPER_KEY) === 'A4' ? 'A4' : 'A5'));
  const [copies, setCopies] = useState<'1' | '2'>(() => (localStorage.getItem(COPIES_KEY) === '2' ? '2' : '1'));
  const print = () => {
    localStorage.setItem(PAPER_KEY, paper);
    localStorage.setItem(COPIES_KEY, copies);
    printNow(paper, paper === 'A5' ? 'landscape' : 'portrait');
  };
  return (
    <Dialog
      title={t('payReceiptTitle')}
      subtitle={`${t('payColReceipt')} ${payment.receipt_no ?? '—'}`}
      icon="receipt"
      width={760}
      onClose={onClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); print(); } }}
      footer={
        <>
          <span className="muted small">{t('payPaper')}</span>
          <div style={{ width: 110 }}><Segmented value={paper} onValue={setPaper} label={t('payPaper')} options={[{ value: 'A5', label: 'A5' }, { value: 'A4', label: 'A4' }]} /></div>
          <span className="muted small">{t('payCopies')}</span>
          <div style={{ width: 90 }}><Segmented value={copies} onValue={setCopies} label={t('payCopies')} options={[{ value: '1', label: '1' }, { value: '2', label: '2' }]} /></div>
          <span className="grow" />
          <Button onClick={onClose}>{t('close')}</Button>
          <Button variant="primary" icon="print" shortcut="Ctrl+P" onClick={print}>{t('payPrint')}</Button>
        </>
      }
    >
      <div style={{ background: '#eef1f5', margin: '-16px -20px', padding: 22 }}>
        <div style={{ width: 600, margin: '0 auto', boxShadow: '0 4px 16px rgba(16,24,40,.12)' }}><Receipt p={payment} /></div>
      </div>
      <PrintArea>
        {Array.from({ length: Number(copies) }, (_, i) => <div key={i} className="print-page"><Receipt p={payment} /></div>)}
      </PrintArea>
    </Dialog>
  );
}
