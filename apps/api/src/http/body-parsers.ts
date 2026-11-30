import type { INestApplication } from '@nestjs/common';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';

// JSON body limits: the temporary Health Connect intake
// (validate-health-connect-data design decision 3) and the ingestion
// (ingest-health-connect-metrics design decision 7) accept 10 MB, since a
// first sync carries days of heart rate; every other route keeps Express's
// 100 kB. Called before the application initialises, so Nest, finding a JSON
// parser applied, adds none of its own.

const LARGE_BODY_PATHS = [
  /^\/health-connect\/deliveries\/?$/,
  /^\/health-connect\/records\/?$/,
];

const largeBodyParser = express.json({ limit: '10mb' });

/** Applies the API's JSON body parsers; `main.ts` calls it before `listen`. */
export const useBodyParsers = (app: INestApplication): void => {
  // Express matches `use` paths by prefix, while its routing ignores a
  // trailing slash, so the large-body paths are matched here exactly.
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (
      request.method === 'POST' &&
      LARGE_BODY_PATHS.some((path) => path.test(request.path))
    ) {
      largeBodyParser(request, response, next);
    } else {
      next();
    }
  });
  // A body the large-body parser read is skipped here.
  app.use(express.json({ limit: '100kb' }));
};
