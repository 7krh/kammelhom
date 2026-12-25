import { config } from '../config.js';
import type { Db } from '../store/db.js';
import { DynamoDb } from '../store/dynamoDb.js';

export function lambdaDb(): Db {
  // Without it, every copy would forget its accounts after a while
  if (!config.tableName) throw new Error('TABLE_NAME must be set');
  return new DynamoDb(config.tableName);
}
