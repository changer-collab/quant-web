import { eq } from 'drizzle-orm';
import type { RunInput } from '../types.js';
import { getApiDb } from './connection.js';
import { runInputs } from './schema.js';

export class RunRepository {
  saveInput(id: string, input: RunInput) {
    getApiDb().insert(runInputs).values({ id, input }).run();
  }
  getInput(id: string) {
    return getApiDb().select().from(runInputs).where(eq(runInputs.id, id)).get()?.input;
  }
}
