/** Stands in for a reader of files in tests: does what the file is named after. */
const keep: unknown[] = [];

process.once('message', (job: { file: { name: string }; language?: string }) => {
  if (job.file.name === 'language')
    return process.send?.({ read: { language: job.language } }, () => process.exit(0));
  if (job.file.name === 'endless') for (;;);
  if (job.file.name === 'greedy') for (;;) keep.push(Buffer.alloc(1024 * 1024, 1));
  if (job.file.name === 'crash') process.exit(3);
  const started = Date.now();
  setTimeout(() => process.send?.({ read: { started, ended: Date.now() } }, () => process.exit(0)), 300);
});
