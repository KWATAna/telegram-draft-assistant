export function decide(watch, snapshot) {
  if (!watch || snapshot.chatId !== watch.chatId || !snapshot.latest) return 'ignore';
  if (snapshot.latest.id <= watch.highWater) return 'ignore';
  if (snapshot.latest.role === 'owner') return 'answered';
  if (snapshot.unsupported) return 'unsupported';
  return 'draft';
}

export function isCurrent(watch, job) {
  return Boolean(watch && watch.highWater === job.messageId && watch.jobId === job.id);
}
