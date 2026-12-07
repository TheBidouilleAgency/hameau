// Errors the interface may show: the French text (older front ends display it as is), plus a
// stable code and its params so the interface can translate it (see web/src/i18n.ts, "err.*").

export class CodedError extends Error {
  code?: string;
  params?: Record<string, string | number>;
  constructor(message: string, code?: string, params?: Record<string, string | number>) {
    super(message);
    this.code = code;
    this.params = params;
  }
}

/** The code and params of an error, if it has them, to forward them in another error. */
export function codeOf(e: unknown): [string | undefined, Record<string, string | number> | undefined] {
  return e instanceof CodedError ? [e.code, e.params] : [undefined, undefined];
}
