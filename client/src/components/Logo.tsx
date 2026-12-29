import React from 'react';
import { t } from '../i18n';

/** The logo. index.html has the same one, for the time before the game. `wait`: something is loading. */
export const Logo: React.FC<{ className?: string; wait?: boolean; hidden?: boolean }> = ({ className = '', wait, hidden }) => (
  <div {...(hidden ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('كمّلهم') })} className={`logo ${wait ? 'logo-wait' : ''} ${className}`}>
    {Array.from({ length: 8 }, (_, i) => <i key={i} />)}
    <i className="logo-word" />
  </div>
);
