import React from 'react';
import { t } from '../../i18n';

/** What staff write most, in the language of the page. */
const REPLIES = [
  'اسمك ما يناسب اللعبة، غيّره لو سمحت.',
  'كلامك في الدردشة ما يناسب اللعبة.',
  'لا تطلع من الصكة قبل تخلص، تخرب على الباقين.',
  'وصلتنا بلاغات عنك، نتمنى تلعب بنظافة.',
  'شفنا بلاغك وتصرفنا، شكراً لك.',
] as const;

/** Fills the field beside it. It can still be changed before it is sent. */
export const ReadyReplies: React.FC<{ replies?: readonly string[]; onPick: (text: string) => void }> = ({ replies = REPLIES.map((r) => t(r)), onPick }) => (
  <select
    aria-label={t('ردود جاهزة')}
    data-testid="admin-replies"
    value=""
    onChange={(e) => onPick(e.target.value)}
    className="lobby-field h-11 w-full rounded-xl px-3.5 text-sm font-bold cursor-pointer"
  >
    <option value="">{t('ردود جاهزة')}</option>
    {replies.map((r) => <option key={r} value={r}>{r}</option>)}
  </select>
);
