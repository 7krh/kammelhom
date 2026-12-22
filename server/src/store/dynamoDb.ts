import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { inSeconds, isLive, type Db, type Item, type Key, type Page, type QueryOptions, type Write } from './db.js';

/** The same promises as `MemoryDb`, kept by DynamoDB and shared by all servers. */
export class DynamoDb implements Db {
  private client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });

  constructor(private table: string) {}

  async get<T extends Item>({ pk, sk }: Key): Promise<T | null> {
    const { Item: found } = await this.client.send(
      new GetCommand({ TableName: this.table, Key: { pk, sk }, ConsistentRead: true })
    );
    return found && isLive(found as Item) ? (found as T) : null;
  }

  private async page<T extends Item>(index: boolean, value: string, o: QueryOptions): Promise<Page<T>> {
    const limit = o.limit ?? 100;
    const items: T[] = [];
    let start = o.after ? (JSON.parse(o.after) as Record<string, string>) : undefined;
    do {
      const res = await this.client.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: index ? 'groups' : undefined,
          ConsistentRead: !index,
          KeyConditionExpression: o.prefix ? '#p = :p AND begins_with(#s, :s)' : '#p = :p',
          // Expired items stay for a while, until DynamoDB removes them
          FilterExpression: 'attribute_not_exists(#t) OR #t > :now',
          ExpressionAttributeNames: { '#p': index ? 'gpk' : 'pk', '#t': 'ttl', ...(o.prefix && { '#s': index ? 'gsk' : 'sk' }) },
          ExpressionAttributeValues: { ':p': value, ':now': inSeconds(Date.now()), ...(o.prefix && { ':s': o.prefix }) },
          Limit: limit - items.length,
          ScanIndexForward: !o.reverse,
          ExclusiveStartKey: start,
        })
      );
      items.push(...((res.Items ?? []) as T[]));
      start = res.LastEvaluatedKey as Record<string, string> | undefined;
    } while (start && items.length < limit);
    return { items, next: start && JSON.stringify(start) };
  }

  query<T extends Item>(pk: string, options: QueryOptions = {}): Promise<Page<T>> {
    return this.page(false, pk, options);
  }

  queryIndex<T extends Item>(gpk: string, options: QueryOptions = {}): Promise<Page<T>> {
    return this.page(true, gpk, options);
  }

  async write(...writes: Write[]): Promise<boolean> {
    const now = inSeconds(Date.now());
    const condition = (expect: 'new' | number | undefined) => {
      if (expect === undefined) return {};
      if (expect === 'new') {
        return {
          ConditionExpression: 'attribute_not_exists(pk) OR #t <= :now',
          ExpressionAttributeNames: { '#t': 'ttl' },
          ExpressionAttributeValues: { ':now': now },
        };
      }
      return { ConditionExpression: 'v = :v', ExpressionAttributeValues: { ':v': expect } };
    };
    const TransactItems = await Promise.all(
      writes.map(async (w) => {
        const TableName = this.table;
        if ('remove' in w) return { Delete: { TableName, Key: { pk: w.remove.pk, sk: w.remove.sk }, ...condition(w.expect) } };
        if ('check' in w) {
          const { ConditionExpression = '', ...rest } = condition(w.expect);
          return { ConditionCheck: { TableName, Key: { pk: w.check.pk, sk: w.check.sk }, ConditionExpression, ...rest } };
        }
        const before = typeof w.expect === 'number' ? w.expect : w.expect === 'new' ? 0 : ((await this.get(w.put))?.v ?? 0);
        return { Put: { TableName, Item: { ...w.put, v: before + 1 }, ...condition(w.expect) } };
      })
    );
    try {
      await this.client.send(new TransactWriteCommand({ TransactItems }));
      return true;
    } catch (err) {
      const reasons = err instanceof TransactionCanceledException ? (err.CancellationReasons ?? []) : [];
      if (reasons.some((r) => r.Code === 'ConditionalCheckFailed' || r.Code === 'TransactionConflict')) return false;
      throw err;
    }
  }
}
