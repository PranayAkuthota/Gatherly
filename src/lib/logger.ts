// Safe structured logger (D-31, Spec section 10).
// Never logs request bodies, Authorization headers, passwords, hashes, or tokens.

export interface RequestLogEntry {
  readonly type: 'request';
  readonly requestId: string;
  readonly method: string;
  readonly route: string;
  readonly statusCode: number;
  readonly durationMs: number;
}

export interface ErrorLogEntry {
  readonly type: 'error';
  readonly requestId: string;
  readonly errorClass: string;
  readonly prismaCode?: string;
}

export interface Logger {
  info(entry: RequestLogEntry): void;
  error(entry: ErrorLogEntry): void;
}

export const consoleLogger: Logger = {
  info(entry) {
    console.log(JSON.stringify(entry));
  },
  error(entry) {
    console.error(JSON.stringify(entry));
  },
};

export const silentLogger: Logger = {
  info() {},
  error() {},
};
