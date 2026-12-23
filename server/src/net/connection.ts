import type { SessionUser } from '../auth/sessions.js';

/** A player's connection: a real socket here, or a stand-in for one on another server. */
export interface Connection {
  readonly id: string;
  readonly connected: boolean;
  /** The address is only known on the server the player is connected to. */
  readonly data: { user: SessionUser; address?: string };
  on(event: string, handler: (...args: any[]) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  disconnect(close?: boolean): unknown;
}
