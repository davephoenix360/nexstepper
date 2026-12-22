import { testEvent } from './client';
import { lifecycleOnboarding } from './lifecycle';

/** Every function served at /api/inngest. */
export const functions = [testEvent, lifecycleOnboarding];
