import React from 'react';
import { lazy } from '../../lazy';

const PastGames = lazy(() => import('./PastGames'));
const PastGame = lazy(() => import('./PastGame'));
const Watch = lazy(() => import('./Watch'));

/** `#/games/past`: the finished ones. `#/games/past-<id>`: one of them. Any other is the code of a running table. */
const GamePage: React.FC<{ id?: string }> = ({ id = '' }) => {
  if (id === 'past') return <PastGames />;
  return id.startsWith('past-') ? <PastGame id={id.slice(5)} /> : <Watch id={id} />;
};
export default GamePage;
