/** Carries messages between game servers. Fast, but a message can be lost: senders must cope. */
export interface Bus {
  /** Calls `receive` for messages to `serverId` and for messages to everyone. */
  listen(serverId: string, receive: (message: unknown) => void): void;
  send(serverId: string, message: object): void;
  sendAll(message: object): void;
  close(): void;
}

/** For one server, and for tests with several servers in one process. */
export class MemoryBus {
  private receivers = new Map<string, (message: unknown) => void>();

  /** One server's connection to the bus. */
  connect(): Bus {
    let id = '';
    const deliver = (to: string, message: object) => {
      const copy = JSON.stringify(message);
      setImmediate(() => this.receivers.get(to)?.(JSON.parse(copy)));
    };
    return {
      listen: (serverId, receive) => {
        id = serverId;
        this.receivers.set(serverId, receive);
      },
      send: deliver,
      sendAll: (message) => {
        for (const to of this.receivers.keys()) deliver(to, message);
      },
      close: () => this.receivers.delete(id),
    };
  }
}
