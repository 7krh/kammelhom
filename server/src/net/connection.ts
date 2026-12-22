import type { SessionUser } from '../auth/sessions.js';

/** A player's connection: a real socket here, or a stand-in for one on another server. */
export interface Connection {
  readonly id: string;
  readonly connected: boolean;
  readonly data: { user: SessionUser };
  on(event: string, handler: (...args: any[]) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  disconnect(close?: boolean): unknown;
}
