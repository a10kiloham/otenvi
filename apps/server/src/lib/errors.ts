export class HttpError extends Error {
  constructor(public status: number, message: string, public code: string = 'error', public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Not found') => new HttpError(404, what, 'not_found');
export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, 'bad_request', details);
export const conflict = (msg: string) => new HttpError(409, msg, 'conflict');
