import type { StandardSchemaV1 } from '@standard-schema/spec';

export type PayloadParser<P> = (input: unknown) => P | Promise<P>;

export type PayloadSchema<P = unknown> = StandardSchemaV1<unknown, P> | PayloadParser<P>;

export type InferPayload<S> =
  S extends StandardSchemaV1<unknown, infer O>
    ? O
    : S extends (input: unknown) => infer R
      ? Awaited<R>
      : never;

export type InferPayloadInput<S> =
  S extends StandardSchemaV1<infer I, unknown> ? I : InferPayload<S>;

export class PayloadValidationError extends Error {
  override readonly name = 'PayloadValidationError';

  constructor(
    readonly issues: readonly StandardSchemaV1.Issue[],
    options?: ErrorOptions,
  ) {
    super(issues.map(formatIssue).join('; '), options);
  }
}

export async function parsePayload<P>(
  schema: PayloadSchema<P> | undefined,
  input: unknown,
): Promise<P> {
  if (!schema) {
    return input as P;
  }
  // ArkType schemas are callable and Standard Schemas at once, so check for `~standard` first.
  if ('~standard' in schema) {
    const result = await schema['~standard'].validate(input);
    if (result.issues) {
      throw new PayloadValidationError(result.issues);
    }
    return result.value;
  }
  try {
    return await schema(input);
  } catch (cause) {
    throw new PayloadValidationError(
      [{ message: cause instanceof Error ? cause.message : String(cause) }],
      { cause },
    );
  }
}

function formatIssue(issue: StandardSchemaV1.Issue): string {
  const path = issue.path
    ?.map((segment) => String(typeof segment === 'object' ? segment.key : segment))
    .join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
