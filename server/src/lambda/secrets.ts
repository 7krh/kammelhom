import { GetParametersCommand, SSMClient } from '@aws-sdk/client-ssm';

/** SSM gives at most this many at once. */
const AT_ONCE = 10;

/** Puts the secrets where `config.ts` looks for them. Call it before anything loads that file. */
export async function loadSecrets(): Promise<void> {
  // Development checks less. A Lambda is never that, also when somebody forgets to say so
  process.env.NODE_ENV = 'production';
  const wanted = Object.entries(JSON.parse(process.env.SECRET_PARAMETERS || '{}') as Record<string, string>);
  if (wanted.length === 0) return;
  const client = new SSMClient({});
  for (let i = 0; i < wanted.length; i += AT_ONCE) {
    const some = wanted.slice(i, i + AT_ONCE);
    const { Parameters = [] } = await client.send(new GetParametersCommand({ Names: some.map(([, path]) => path), WithDecryption: true }));
    for (const [name, path] of some) {
      const value = Parameters.find((p) => p.Name === path || p.ARN === path)?.Value;
      if (value === undefined) throw new Error(`the parameter for ${name} does not exist`);
      process.env[name] = value;
    }
  }
}
