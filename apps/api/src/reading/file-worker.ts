import { answer, type Job } from './files.js';

process.once('message', (job: Job) => {
  process.send?.(answer(job), () => process.exit(0));
});
