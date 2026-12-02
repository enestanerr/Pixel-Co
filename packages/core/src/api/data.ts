// The recorded data as a file (docs/20 §5, docs/18, decision 0034). Exporting only reads; deleting is
// the command line's, with the engine stopped.
import { z } from 'zod';

export const DATA_EXPORT_PATH = '/api/v1/data/export';

/** `POST /api/v1/data/export`: every project's data, or one project's by its id. */
export const DataExportRequest = z.object({ project: z.string().min(1).max(200).optional() }).strict();
export type DataExportRequest = z.infer<typeof DataExportRequest>;

/** The file's name: the command, `data`, an optional project part, the UTC day. */
export const DATA_FILE_NAME = /^[a-z0-9-]+-data(-[A-Za-z0-9_-]{1,40})?-\d{4}-\d{2}-\d{2}\.json$/;
